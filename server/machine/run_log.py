"""What the machine has cut: one line for every run of a program, kept beside the programs.

The console's tick calls look() with what LinuxCNC says. A run begins when a program starts to run and ends when the
machine stands still again. Kept of it: the program's name and a mark of its text, when, how it ended, the minutes it ran and
the minutes it was held (feed hold, waiting for a tool), and for each tool its minutes and the overrides it ran with. The page
makes the rest of it (page/run/next_runs.js): "Cut 3 times", feeds that were better than planned, how long things really take.

A row:
  id        when it began, in ms: its name
  program   the file; mark: a mark of its text (program_mark() in console_core.py); from: the G-code line it began at, 0: the top
  start, end  seconds since 1970
  ended     finished | stopped | estop | off (the power) | lost (the console was not there when it ended)
  line, ngc, tool   where it was then: the line as the page shows it, the G-code line, the tool in the spindle or waited for
  cut, held, waited   minutes: it ran, it stood still, and how much of that was for tools
  plan      minutes the page had planned for it, null: not known
  tools     [{t, min: it ran, cut: of these not rapid moves, feed, speed: [average, the last it settled on, share of the
            time it was 8 % or more away from 100, on that side], said: what somebody answered about it, work: {kind: share}: what
            its cutting was for by the plan ("clear", "finish"), as one kind wears a cutter more than another; not there: not known}]
  changes   [[tool, minutes from the machine's question until it went on]]
  material  what was cut, by the name the planner has for it ("steel"); not there: not known
  measured  what the touch probe measured on the piece, in one line (part_probe.py); not there: it was not
  sim       the whole console was on a simulated machine

Nothing else is kept: no names of people, no addresses, nothing of the program itself.
"""
from __future__ import annotations

import json
import os
import re
import sys
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

try:
    import fcntl
except ImportError:                 # not on every system: then only one console writes
    fcntl = None

KEEP = 500          # runs
SAVE_S = 10.0       # the run under way is written down this often, for a console that is started again in the middle of it
SETTLE_S = 0.4      # it has ended when the machine stood still this long
ASKED_S = 8.0       # a run that somebody ended has ended by then
HELD_S = 5.0        # an override that stayed this long is one it settled on
AWAY = 8            # percent off 100
MEASURE_S = 6 * 3600.0      # a run that was ended to measure a tool goes on within this time, or it was stopped there
ENDS = ("finished", "stopped", "estop", "off", "lost")
SAID = ("program", "always", "no")


def is_simulator(ini_path) -> bool:
    """Whether a LinuxCNC configuration has no machine behind it, by its own name or that of its HAL files."""
    try:
        text = Path(ini_path).read_text(encoding="utf-8", errors="replace")
    except (OSError, TypeError):
        return False
    said = re.findall(r"^\s*(MACHINE|HALFILE)\s*=\s*(.+?)\s*$", text, re.M | re.I)
    return any(re.search(r"(?<![a-z])sim(?![a-z])|simulat", v if k.upper() == "MACHINE" else Path(v.split()[0]).name, re.I) for k, v in said)


@dataclass
class Look:
    """The machine at one moment. on: a program is running, or held in the middle."""
    on: bool
    held: bool = False
    change: int | None = None       # it waits for this tool (0: for an empty spindle)
    tool: int = 0
    feed: int = 100
    speed: int = 100
    cutting: bool = True            # no rapid move
    line: int = 0
    ngc: int = 0
    over: bool = False              # all its cuts are done
    there: bool = False             # it stands where the program ends: when it stands still there by itself, it has finished
    faults: int = 0                 # LinuxCNC's error messages so far
    estop: bool = False
    power: bool = True
    file: str = ""                  # what LinuxCNC has open: the same after the console was started again


def read_work(said) -> dict:
    """{tool: {kind of work: share of its minutes}}, from the minutes the page has planned: {"7": {"clear": 3.2, "finish": 0.8}}"""
    out = {}
    for n, by in list(said.items())[:200] if isinstance(said, dict) else ():
        some = {k: float(v) for k, v in by.items() if isinstance(k, str) and re.fullmatch(r"[a-z]{1,20}", k) and isinstance(v, (int, float)) and not isinstance(v, bool) and 0 < v < 1e6} if isinstance(by, dict) and str(n).isdigit() else {}
        if some:
            out[str(int(n))] = {k: round(v / sum(some.values()), 3) for k, v in list(some.items())[:20]}
    return out


def _count(rec: dict, pct: int, dt: float) -> None:
    """dt seconds at this override"""
    by = rec["by"]
    by[str(pct)] = by.get(str(pct), 0.0) + dt
    if rec["now"][0] != pct:
        rec["now"] = [pct, 0.0]
    rec["now"][1] += dt
    if rec["now"][1] >= HELD_S:
        rec["last"] = pct


def _sum(rec: dict) -> list:
    """[average, the last it settled on, share of the time away from 100 on that side]"""
    by = {int(p): s for p, s in rec["by"].items()}
    total = sum(by.values())
    if total <= 0:
        return [100, 100, 0]
    average = sum(p * s for p, s in by.items()) / total
    side = 1 if average >= 100 else -1
    away = sum(s for p, s in by.items() if (p - 100) * side >= AWAY)
    last = rec["last"] if rec["last"] is not None else max(by, key=lambda p: by[p])
    return [round(average), last, round(away / total, 2)]


class RunLog:
    """path: None: nothing is written, it lasts as long as the console. sim: the machine is a simulated one."""

    def __init__(self, path: Path | None = None, sim: bool = False):
        self.path = Path(path) if path else None
        self.sim = sim
        self.version = 0                    # goes up when there is something new to see
        self.now: dict | None = None        # the run under way
        self.before: dict | None = None     # one that was ended to measure a tool: the next start may go on with it
        self._t: float | None = None
        self._still: float | None = None    # when it was first seen to stand still
        self._how: str | None = None        # how the last one ended: one of ENDS
        self._kept: dict | None = None      # a run that an earlier console left open
        self._saved = 0.0
        self._asked = 0.0                   # when somebody ended it
        self._faults: int | None = None
        self._fault_at = float("-inf")      # when the last error message came
        self._io = threading.Lock()
        self._gen = 0
        self._writer: threading.Thread | None = None
        self._told = False
        self._stamp = None
        self.rows: list[dict] = []
        self.dropped: Callable[[list[dict]], None] | None = None        # told which rows are leaving the log
        if self.path is not None:
            self._load()

    # ------------------------------------------------------------------ files
    @property
    def _now_path(self) -> Path:
        return self.path.with_name(f"{self.path.stem}.now.json")

    def _trouble(self, e: Exception) -> None:
        if not self._told:
            self._told = True
            print(f"[runs] not written, kept until the console ends: {e}", file=sys.stderr)

    def _read(self) -> list[dict]:
        try:
            text = self.path.read_text(encoding="utf-8", errors="replace")
        except FileNotFoundError:
            return []
        rows = {}
        for ln in text.splitlines():
            try:
                r = json.loads(ln)
            except ValueError:
                continue                    # half a line, or somebody typed in it
            if isinstance(r, dict) and isinstance(r.get("id"), int) and isinstance(r.get("program"), str) and r.get("ended") in ENDS and isinstance(r.get("tools"), list):
                rows[r["id"]] = r
        return sorted(rows.values(), key=lambda r: r["id"])

    def _look_at_file(self):
        try:
            st = self.path.stat()
            return st.st_mtime_ns, st.st_size
        except OSError:
            return None

    def _load(self) -> None:
        try:
            self.rows, self._stamp = self._read(), self._look_at_file()
        except OSError as e:
            self._trouble(e)
        try:
            left = json.loads(self._now_path.read_text(encoding="utf-8"))
            if not (isinstance(left, dict) and isinstance(left.get("id"), int) and isinstance(left.get("tools"), dict) and isinstance(left.get("last"), (int, float)) and isinstance(left.get("program"), str)):
                left = None
        except (OSError, ValueError):
            left = None
        if left and left.get("asked") == "measure":
            self.before = left              # its row is there already
        elif left and not any(r["id"] == left["id"] for r in self.rows):
            self._kept = left

    def _last(self, rows: list[dict]) -> list[dict]:
        if self.dropped and len(rows) > KEEP:
            self.dropped(rows[:-KEEP])
        return rows[-KEEP:]

    def _change(self, fn: Callable[[list[dict]], list[dict]]) -> None:
        """fn(rows) -> rows, on what the file holds now: another console may have written to it. The file is whole at every moment."""
        self.version += 1
        if self.path is None:
            self.rows = self._last(fn(self.rows))
            return
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with open(self.path.with_name(self.path.name + ".lock"), "w") as lock:
                for _ in range(25 if fcntl else 0):
                    try:
                        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                        break
                    except OSError:
                        time.sleep(0.02)
                rows = self._last(fn(self._read()))
                new = self.path.with_name(f"{self.path.name}.{os.getpid()}.new")
                with open(new, "w", encoding="utf-8") as fh:
                    fh.writelines(json.dumps(r, separators=(",", ":")) + "\n" for r in rows)
                    fh.flush()
                    os.fsync(fh.fileno())
                os.replace(new, self.path)
            self.rows, self._stamp = rows, self._look_at_file()
        except OSError as e:
            self._trouble(e)
            self.rows = self._last(fn(self.rows))

    def _save_now(self, run: dict | None, wait: bool = False) -> None:
        """The run under way in its own file; None: there is none. In a thread, so that a slow disk never holds up the console."""
        if self.path is None:
            return
        if self._writer is not None and self._writer.is_alive() and not wait and run is not None:
            return                          # the next one will do
        self._gen += 1
        gen, text = self._gen, json.dumps(run, separators=(",", ":")) if run is not None else ""

        def write() -> None:
            with self._io:
                if gen != self._gen:
                    return                  # something newer was written meanwhile
                try:
                    if not text:
                        self._now_path.unlink(missing_ok=True)
                        return
                    self.path.parent.mkdir(parents=True, exist_ok=True)
                    new = self._now_path.with_name(self._now_path.name + ".new")
                    new.write_text(text, encoding="utf-8")
                    os.replace(new, self._now_path)
                except OSError as e:
                    self._trouble(e)
        if wait or run is None:
            write()
            return
        self._writer = threading.Thread(target=write, name="run-log", daemon=True)
        self._writer.start()

    # ------------------------------------------------------------------ the run under way
    @property
    def waiting(self) -> bool:
        """An earlier console left a run open: whether it still goes on is not known yet."""
        return self._kept is not None

    @property
    def taken_up(self) -> bool:
        """The run under way began before this console did."""
        return bool(self.now and self.now.get("taken_up"))

    def look(self, t: float, at: Look, begin: Callable[[], dict], wall: float | None = None) -> None:
        """t: seconds that only go forward. begin() -> {program, mark, from, from_tool, plan, material}, asked when a run starts."""
        wall = time.time() if wall is None else wall
        dt = 0.0 if self._t is None else max(0.0, t - self._t)
        self._t = t
        if at.faults != self._faults:
            self._faults, self._fault_at = at.faults, t if self._faults is not None else self._fault_at
        if self._kept is not None:          # an earlier console saw this one begin
            self.now, self._kept = self._kept, None
            gap = max(0.0, wall - self.now["last"])
            if not at.on or at.file != self.now["file"] or gap >= 86400:
                self._close("lost", self.now["last"])
            else:
                self.now["taken_up"] = True
                dt = gap
        if not at.on:
            if self.now is None:
                return
            if self._still is None:
                self._still = t
                self.now["over"] = at.over or self.now["over"] or ((at.there or self.now["there"]) and not self.now["asked"])
                self.now["estop"], self.now["power"] = at.estop, at.power
            elif not self.now["over"]:      # which of the two LinuxCNC says first is not known
                self.now["estop"], self.now["power"] = at.estop or self.now["estop"], at.power and self.now["power"]
            if t - self._still >= SETTLE_S:
                if self._fault_at >= self._still - 1:
                    self.now["over"] = False            # an error ended it, wherever that was
                self._close(None, wall)
            return
        if self._still is not None:
            self._still = None
            if self.now is not None and self.now["asked"]:
                self._close(None, wall)     # ended by hand, and the next one is running already
        if self.now is None:
            self._begin(begin(), at, wall)
            dt = 0.0
        run = self.now
        if run["asked"] and t - self._asked > ASKED_S:
            run["asked"], run["at"] = "", None          # it did not end: it goes on
        self._add(run, at, dt)
        run["last"] = round(wall, 1)
        run["over"], run["there"] = at.over, at.there
        run["line"], run["ngc"], run["tool"] = at.line, at.ngc, at.change or at.tool
        mode = [at.change, at.held, at.tool]
        if mode != run["mode"] or not 0 <= t - self._saved < SAVE_S:
            run["mode"], self._saved = mode, t
            self._save_now(run)

    def _begin(self, said: dict, at: Look, wall: float) -> None:
        was, self.before, mark = self.before, None, str(said.get("mark") or "")[:16]
        if was and said.get("from") and said.get("from_tool") == was["at"] and said.get("program") == was["program"] and wall - was["last"] < MEASURE_S:
            # the tool it was ended for is measured: the same run goes on, and all of that was a tool change
            gap = max(0.0, wall - was["last"])
            was["held"] += gap
            was["waited"] += gap
            if was["change"]:
                was["change"][1] += gap
            if mark != was["mark"]:
                was["mark"], was["plan"] = mark, None
            was.update(asked="", at=None, estop=False, power=True, file=at.file)
            self.now = was
            self._change(lambda rows: [r for r in rows if r["id"] != was["id"]])
            return
        plan = said.get("plan")
        of = said.get("material")
        self.now = {"id": self._new_id(wall), "material": of if isinstance(of, str) and re.fullmatch(r"[a-z]{1,20}", of) else "", "program": str(said.get("program") or "")[:120], "mark": mark, "from": int(said.get("from") or 0), "work": read_work(said.get("work")),
                    "plan": round(float(plan), 3) if isinstance(plan, (int, float)) and not isinstance(plan, bool) and 0 < plan < 1e5 else None,
                    "start": int(wall), "last": wall, "file": at.file, "line": 0, "ngc": 0, "tool": at.tool, "cut": 0.0, "held": 0.0, "waited": 0.0, "tools": {}, "changes": [], "change": None,
                    "over": False, "there": False, "asked": "", "at": None, "estop": False, "power": True, "mode": None}

    def _new_id(self, wall: float) -> int:
        """Later runs have larger ones, also when the clock was put back or is wrong after a start: what came first is known by it (shop_facts.py)"""
        return max(int(wall * 1000), *(r["id"] + 1 for r in self.rows), 0)

    @staticmethod
    def _add(run: dict, at: Look, dt: float) -> None:
        if run["change"] is not None and at.change != run["change"][0]:
            if len(run["changes"]) < 100:
                run["changes"].append(run["change"])
            run["change"] = None
        if at.change is not None:
            if run["change"] is None:
                run["change"] = [at.change, 0.0]
            run["change"][1] += dt
            run["held"] += dt
            run["waited"] += dt
        elif at.held:
            run["held"] += dt
        else:
            run["cut"] += dt
            one = run["tools"].get(str(at.tool))
            if one is None:
                if len(run["tools"]) >= 60:
                    return
                one = run["tools"][str(at.tool)] = {"s": 0.0, "c": 0.0, **{k: {"by": {}, "now": [100, 0.0], "last": None} for k in ("feed", "speed")}}
            one["s"] += dt
            if at.cutting:
                one["c"] += dt
                _count(one["feed"], at.feed, dt)
                _count(one["speed"], at.speed, dt)

    @property
    def finished(self) -> bool:
        """The last run came to its end. While it is not known yet which it was, right after it stood still: as it looks"""
        run = self.now
        return self._how == "finished" if run is None else bool(run["over"]) and not run["asked"] and not run["estop"] and run["power"]

    def ask(self, why: str, tool: int = 0) -> None:
        """Somebody ends the run by hand: "reset", or "measure": to measure this tool, and to go on then."""
        if self.now is not None:
            self.now["asked"], self.now["at"], self._asked = why, tool or None, self._t or 0.0

    def _close(self, how: str | None, wall: float) -> None:
        run, self.now, self._still = self.now, None, None
        measure = run["asked"] == "measure" and bool(run["at"])
        if how is None or run["over"]:
            how = "estop" if run["estop"] else "off" if not run["power"] else "finished" if run["over"] and not measure else "stopped"
        self._how = how
        minutes = lambda s: round(s / 60, 2)  # noqa: E731
        row = {"id": run["id"], "program": run["program"], "mark": run["mark"], "from": run["from"], "start": run["start"], "end": int(wall), "ended": how,
               "line": run["line"], "ngc": run["ngc"], "tool": run["tool"], "cut": minutes(run["cut"]), "held": minutes(run["held"]), "waited": minutes(run["waited"]), "plan": run["plan"],
               "tools": [{"t": int(n), "min": minutes(o["s"]), "cut": minutes(o["c"]), "feed": _sum(o["feed"]), "speed": _sum(o["speed"]), **({"work": run["work"][n]} if n in (run.get("work") or {}) else {})} for n, o in run["tools"].items() if o["c"] >= 0.5 or o["s"] >= 3],
               "changes": [[n, minutes(s)] for n, s in run["changes"]], **({"material": run["material"]} if run.get("material") else {}), **({"sim": True} if self.sim else {})}
        self.before = run if measure and how == "stopped" else None
        if how != "finished" and run["cut"] < 1 and not run["changes"] and not self.before:
            self._save_now(None)            # started and stopped at once: that is no cut
            return
        self._change(lambda rows: [*(r for r in rows if r["id"] != row["id"]), row])
        self._save_now(self.before, wait=True)

    def close(self) -> None:
        """The console ends. A program that is running goes on without it: the next console takes it up again."""
        if self.now is not None:
            self._save_now(self.now, wait=True)

    def open_run(self) -> dict | None:
        """The run that is under way, or that was ended to measure a tool and may go on: {id, tools: {number: minutes it cut so far}}"""
        run = self.now or self.before
        return {"id": run["id"], "tools": {int(n): o["c"] / 60 for n, o in run["tools"].items()}} if run else None

    def last_id(self) -> int:
        """Of the newest run there is, 0: none. Whatever comes later has a larger one"""
        return max([r["id"] for r in self.newest()] + [r["id"] for r in (self.now, self.before, self._kept) if r], default=0)

    # ------------------------------------------------------------------ for the page
    def newest(self, program: str = "") -> list[dict]:
        """The newest first. program: only those of this file, whatever its ending: NAME.DP is NAME.dp loaded again."""
        if self.path is not None and self._look_at_file() != self._stamp:
            try:
                self.rows, self._stamp = self._read(), self._look_at_file()
            except OSError as e:
                self._trouble(e)
        stem = Path(program).stem.lower()
        return [r for r in reversed(self.rows) if not program or Path(r["program"]).stem.lower() == stem]

    def measured(self, program: str, text: str) -> bool:
        """What the probe measured on the piece that the last run of this program made: one line, instead of the one before"""
        last = next(iter(self.newest(program)), None)
        if last is None:
            return False
        self._change(lambda rows: [{**r, "measured": text[:300]} if r["id"] == last["id"] else r for r in rows])
        return True

    def said(self, run_id, tool, what) -> bool:
        """What somebody answered to a tool's feeds of a run: "program", "always" or "no". It is not asked again."""
        if what not in SAID or not any(r["id"] == run_id and any(q.get("t") == tool for q in r["tools"]) for r in self.newest()):
            return False

        def put(rows: list[dict]) -> list[dict]:
            return [{**r, "tools": [{**q, "said": what} if q.get("t") == tool else q for q in r["tools"]]} if r["id"] == run_id else r for r in rows]
        self._change(put)
        return True
