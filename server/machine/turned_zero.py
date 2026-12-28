"""The turns in a program for a whole part: where it waits for the part to be turned, and where the zero is after that.

planner/sides/part_whole_text.js writes the program and says how it is read: "(HOLDING 2 OF 3: BOTTOM UP)", "(ZERO G55 IS G54 X0 Y-1.25 Z0.5)", then a stop (M0),
the holding's own work offset and its first tool. planner/holding/part_hold.js has the arithmetic behind these numbers.

Every holding has an offset of its own, so all of them can be right before the program starts, and nothing has to be set while it waits: LinuxCNC takes no
command in the middle of a program. At a turn there are three ways on:

  "It is turned and sits against the stop"   the zeros were set at the start, from the first holding's: the machine just goes on.
  "Find it with the probe", or by hand       the run is ended there (turn_stop), the holding's offset is made the active one, and whoever finds the
                                             zero sets it. turn_zero {how: "found"} takes it, and says how far it is from the computed place. The rest is then
                                             started at the holding's first tool, as after "Measure T2" (tool_lengths.rest_of).
  a run that was stopped                     is taken up at any holding (turn_from). Whether the part lies as that holding needs it is asked first (question).

What was found counts for the holdings after it as well: the stop, the jaw and the parallels are where they are, so what was wrong at one is wrong by as much at all.
Nothing starts in a holding whose zero nobody has set: neither computed now nor found since the program was loaded.
"""
from __future__ import annotations

import re
import time

from ai_bridge import read_axis_limits
from tool_lengths import stops as tool_stops

ZEROS = ("G54", "G55", "G56", "G57", "G58", "G59", "G59.1", "G59.2", "G59.3")
NEAR = 2e-4                 # inch: zeros this close are the same
FAR = 100.0                 # inches past the end of the travel: where nothing can go
_HOLDING = re.compile(r"^\s*\(HOLDING (\d+) OF (\d+): (.*?)(?:, PART (\d+) OF (\d+))?\)\s*$")
_ZERO = re.compile(r"^\s*\(ZERO (G5\d(?:\.\d)?) IS (G5\d(?:\.\d)?) X(-?[\d.]+) Y(-?[\d.]+) Z(-?[\d.]+)\)\s*$")
_WAIT = re.compile(r"^\s*(?:N\d+\s*)?M0?0(?!\d)", re.I)
_MOVE = re.compile(r"^\s*(?:N\d+\s*)?G0?[01]\b.*[XYZ]", re.I)
_SAY = re.compile(r"^\s*\((?:MSG,\s*)?(?!DP N)(.*)\)\s*$")


def holdings(gcode: str) -> list[dict]:
    """[{n, of, words, part, parts, line: where it begins, still: the last move before the stop, stop: its M0 (0: none), change: the line of its first tool, tool, wcs,
    zeros: [{wcs, of, add: inches}], say: what to do there}], in the order they are cut; [] for any other program."""
    if "(HOLDING " not in gcode:
        return []
    lines, out, k = gcode.splitlines(), [], 1.0
    changes = tool_stops(gcode)
    for i, raw in enumerate(lines, 1):
        if re.match(r"\s*(?:N\d+\s*)?G2[01]\b", raw):
            k = 1 / 25.4 if "G21" in raw else 1.0
        if m := _HOLDING.match(raw):
            out.append({"n": int(m[1]), "of": int(m[2]), "words": m[3].capitalize(), "part": int(m[4] or 0), "parts": int(m[5] or 0), "line": i, "still": 0, "stop": 0, "change": 0, "tool": 0, "wcs": "", "zeros": [], "say": []})
        elif out and not out[-1]["stop"] and out[-1]["n"] > 1:
            h = out[-1]
            if m := _ZERO.match(raw):
                h["zeros"].append({"wcs": m[1], "of": m[2], "add": [float(v) * k for v in m.groups()[2:]]})
            elif _WAIT.match(raw):
                h["stop"] = i
            elif _MOVE.match(raw):
                h["still"], h["say"] = i, []
            elif h["still"] and (m := _SAY.match(raw)):
                h["say"].append(m[1].strip())
    for h, nxt in zip(out, [*out[1:], None]):
        c = next((s for s in changes if s["line"] > max(h["stop"], h["line"]) and (nxt is None or s["line"] < nxt["line"])), None)
        if c:
            h.update(change=c["line"], tool=c["tool"], wcs=ZEROS[c["wcs"] - 1] if c["wcs"] else "")
        h["say"] = " ".join(h["say"])
    return out


def holding_at(found: list[dict], line: int) -> dict | None:
    """The holding this line belongs to, once its stop is behind it."""
    return next((h for h in reversed(found) if line >= max(h["stop"], h["line"])), None)


def places(found: list[dict], known: dict[str, tuple]) -> dict[str, tuple]:
    """Where the zeros are, against the stop, from those that are known (inches). Of what was found the last counts for all that come after it. But what was found
    for soft jaws counts for the part that goes into them only: bars that are screwed on in the place of the vise's jaws stand somewhere else than those jaws."""
    out: dict[str, tuple] = {}
    off: dict[str, tuple] = {}      # of a first zero: how much what was found last is from the place that was computed
    jaws, own = -9, {}              # the holding that cuts soft jaws last, and how far off those were found
    for h in found:
        soft = h["words"].lower().startswith("soft jaws")
        if soft:
            jaws, own = h["n"], {}
        for i, z in enumerate(h["zeros"]):
            base = known.get(z["of"])
            if base is None or z["wcs"] in out:
                continue
            d = own[i] if h["n"] == jaws + 1 and i in own else off.get(z["of"], (0.0, 0.0, 0.0))
            want = tuple(b + a for b, a in zip(base, z["add"]))
            if z["wcs"] in known:
                out[z["wcs"]] = known[z["wcs"]]
                more = tuple(a - b for a, b in zip(known[z["wcs"]], want))
                if soft:
                    own[i] = more
                elif h["n"] != jaws + 1:
                    off[z["of"]] = more
            else:
                out[z["wcs"]] = tuple(a + b for a, b in zip(want, d))
    return out


def off_words(off, mm: bool) -> str:
    """How far a found zero is from the computed one: '0.004 in in X and 0.01 in in Z', or '' when it is where it was thought to be."""
    k, unit, least = (25.4, "mm", 0.02) if mm else (1.0, "in", 0.001)
    said = [f"{round(abs(v) * k, 2 if mm else 3):g} {unit} in {a}" for a, v in zip("XYZ", off) if abs(v) * k >= least]
    return " and ".join([", ".join(said[:-1]), said[-1]] if len(said) > 1 else said)


def question(h: dict) -> str:
    """What has to be true before a run is taken up at this holding."""
    if h["n"] < 2 and not h["stop"]:
        return "The next start is from the beginning: is a new block in, as for the first holding?"
    if h["words"].lower().startswith("soft jaws"):
        return f"Are the two bars for the soft jaws in the vise, with their spacer, as for holding {h['n']} of {h['of']}? They are cut now."
    return f"Does the part lie as for holding {h['n']} of {h['of']}, {h['words'].lower()}{', part ' + str(h['part']) if h['part'] else ''}? All that comes before that has to be cut already."


class Turns:
    """The same beside a running machine. app: the WebConsole."""

    def __init__(self, app) -> None:
        self.app = app
        self._read: tuple = (None, [])
        self._set: dict[str, dict] = {}         # a work offset -> {at: inches, by: "stop" | "found" | "open": nobody has said yet}: set for this program
        self._base: dict[str, tuple] = {}       # the first holding's zeros when that was found
        self._for = None                        # the turns they are for: what is cut may change, and they stay
        self._wrote: dict[str, tuple] = {}      # what stands in an offset because of a turn: nobody else's zero is lost when it is written over

    # ---- what the program has
    def found(self, info: dict) -> list[dict]:
        ver = info.get("version")
        if self._read[0] != ver:
            self._read = (ver, holdings(str(info.get("gcode") or "")))
            turns = [(h["n"], h["wcs"], h["zeros"]) for h in self._read[1]]
            if self._for != turns:
                self._for, self._set, self._base = turns, {}, {}
        return self._read[1]

    def _k(self) -> float:
        return 25.4 if getattr(self.app.backend, "ini_is_metric", False) else 1.0

    def waiting(self, st, found) -> dict | None:
        """The holding whose stop the machine waits at. (A machine that waits says it is on its last move: M0 moves nothing.)"""
        if not found or not st.paused or st.tool_change:
            return None
        line = max(self.app._live.line, 0)
        return next((h for h in found if h["stop"] and h["still"] <= line <= h["stop"]), None)

    def state(self, st, info: dict) -> dict | None:
        found = self.found(info)
        if len(found) < 2:
            return None
        at, frm = self.waiting(st, found), self.app._from
        nxt = next((h for h in found if frm and h["change"] == frm["line"]), None)
        ready = lambda h: all(self._by(z) in ("stop", "found") for z in self._own(h)) or not h["stop"]  # noqa: E731
        return {"holdings": [{"n": h["n"], "of": h["of"], "words": h["words"], "part": h["part"], "parts": h["parts"], "line": h["line"], "stop": h["stop"], "change": h["change"], "tool": h["tool"], "wcs": h["wcs"], "say": h["say"],
                              "against": bool(h["zeros"]), "zero": self._by(h["wcs"])} for h in found],
                "waiting": found.index(at) if at else None, "goes_on": bool(at and ready(at)), "next": found.index(nxt) if nxt else None, "question": question(nxt) if nxt else ""}

    @staticmethod
    def _own(h: dict) -> list[str]:
        return [z["wcs"] for z in h["zeros"]] or ([h["wcs"]] if h["wcs"] else [])

    def _by(self, name: str) -> str:
        return (self._set.get(name) or {}).get("by", "")

    def at_turn(self, line: int) -> bool:
        """Does a start at this line begin right after a turn? Then the machine only goes up before its tool is changed."""
        return any(h["stop"] and h["change"] == line for h in self.found(self.app.backend.program_info()))

    def offsets(self, line=None) -> list[int]:
        """The numbers of the work offsets of the holding that begins with this tool change (none: the first one), one for each vise."""
        found = self.found(self.app.backend.program_info())
        h = next((h for h in found if h["change"] == line), None) if line else found[0] if found else None
        names = [] if h is None else self._own(h) if h["stop"] else [h["wcs"], *(z["of"] for q in found for z in q["zeros"])]
        return sorted({ZEROS.index(n) + 1 for n in names if n in ZEROS})

    # ---- zeros in the machine
    def _read_zero(self, name: str) -> tuple | None:
        """Where this offset is, inches, as LinuxCNC itself says it: it is made the active one for that."""
        be, n = self.app.backend, ZEROS.index(name) + 1
        if int(be.poll().g5x_index or 1) != n and not be.select_wcs(n)[0]:
            return None
        end = time.monotonic() + 2.0
        while time.monotonic() < end:
            st = be.poll()
            if int(st.g5x_index or 1) == n and self.app._machine_idle(st):
                return tuple(float(v) / self._k() for v in st.g5x_offset[:3])
            time.sleep(0.02)
        return None

    def _write_zero(self, name: str, at) -> bool:
        be = self.app.backend
        k = 25.4 if str(be.poll().program_units or "").lower().startswith("mm") else 1.0          # as G10 reads it
        if not be.run_mdi(f"G10 L2 P{ZEROS.index(name) + 1} " + " ".join(f"{a}{v * k:.5f}" for a, v in zip("XYZ", at)))[0]:
            return False
        end = time.monotonic() + 2.0
        while time.monotonic() < end:
            now = self._read_zero(name)
            if now and all(abs(a - b) < NEAR for a, b in zip(now, at)):
                self._wrote[name] = tuple(now)
                return True
            time.sleep(0.02)
        return False

    def ours(self, n: int, row: dict, k: float) -> bool:
        """Does this offset (1: G54) hold what was written there for a turn? row: {x, y, z}, the machine's units"""
        was = self._wrote.get(ZEROS[n - 1])
        return bool(was) and all(abs(float(row[a]) / k - v) < NEAR for a, v in zip("xyz", was))

    def writes(self, line: int = 0) -> list[int]:
        """The offsets that a start at this line writes: those of all holdings that come after a turn, but for the ones that were found"""
        found = self.found(self.app.backend.program_info())
        return sorted({ZEROS.index(z) + 1 for h in found if len(found) > 1 and h["stop"] and h["line"] >= line for z in self._own(h) if z in ZEROS and self._by(z) not in ("found", "open")})

    def unknown(self) -> set[int]:
        """The offsets of holdings whose zero is found only when the machine waits there"""
        found = self.found(self.app.backend.program_info())
        return {ZEROS.index(z) + 1 for h in found if len(found) > 1 and h["stop"] for z in self._own(h) if z in ZEROS and self._by(z) not in ("stop", "found")}

    def shut(self, st, line: int = 0) -> str:
        """Right before a start. The page lets nobody go on at a turn whose zero is not known, but LinuxCNC's own screen has a Resume as well: with a zero from some other job the tool would
        go anywhere. So such an offset lies outside of the travel until its zero is found: LinuxCNC refuses the first move there, and ends the run. '' or what is wrong"""
        found = self.found(self.app.backend.program_info())
        if len(found) < 2 or not self.app._is_real(st):
            return ""
        limits, k, first = read_axis_limits(getattr(self.app.backend, "ini_path", None)), self._k(), holding_at(found, line) or found[0]
        far = tuple(float(limits[a][1]) / k + FAR for a in "XYZ")
        names = [ZEROS[n - 1] for n in sorted(self.unknown()) if ZEROS[n - 1] not in self._own(first)]
        for name in names:
            now = self._read_zero(name)
            if (now is None or any(abs(a - b) > NEAR for a, b in zip(now, far))) and not self._write_zero(name, far):
                return f"{name} could not be set"
        if names:
            self._read_zero(first["wcs"] or "G54")
        return ""

    def _compute(self, st, found, fresh: bool, own: list[str] = ()) -> str:
        """Sets the zeros of all holdings against the stop, but for those that were found. fresh: the first one is about to begin, maybe with another zero than when they were found.
        own: those of the holding that begins now, which somebody may have set by hand meanwhile: that is never written over without asking. '' or what is wrong."""
        known: dict[str, tuple] = {}
        for name in sorted({z["of"] for h in found for z in h["zeros"]}):
            now = self._read_zero(name)
            if now is None:
                return f"{name} can't be read"
            known[name] = now
        if fresh and any(max(abs(a - b) for a, b in zip(v, known.get(n, v))) > NEAR for n, v in self._base.items()):
            self._set = {}                      # another vise, or this one somewhere else
        if fresh:
            self._set = {n: q for n, q in self._set.items() if q["by"] == "found"}
        k, lens = self._k(), self.app._tool_lengths(st)
        have = {**known, **{name: q["at"] for name, q in self._set.items() if q["by"] == "found"}}
        for name, at in places(found, have).items():
            if self._by(name) == "found":
                # (something else may have used that offset since: it is put back. That of the holding that begins now somebody may have set anew: then it is asked)
                now = self._read_zero(name)
                if now and max(abs(a - b) for a, b in zip(now, at)) > NEAR:
                    if name in own:
                        self._set[name] = {"at": now, "by": "open"}
                    elif not self._write_zero(name, at):
                        return f"The zero of {name} could not be set"
                continue
            if self._by(name) == "open":
                continue
            if name in own:
                now = self._read_zero(name)
                if now and max(abs(a - b) for a, b in zip(now, at)) > NEAR:
                    self._set[name] = {"at": now, "by": "open"}
                    continue
            if not self._write_zero(name, at):
                return f"The zero of {name} could not be set"
            self._set[name] = {"at": at, "by": "stop"}
            of = next(z["of"] for h in found for z in h["zeros"] if z["wcs"] == name)
            lens.carried((ZEROS.index(of) + 1, known[of][2] * k), (ZEROS.index(name) + 1, at[2] * k))
        self.app._save_lengths(st)
        return ""

    # ---- before anything moves
    def before_start(self, st, want: dict) -> dict | None:
        """Called when a program is started: the zeros of its holdings are set, or it is said why it does not start."""
        info = self.app.backend.program_info()
        found = self.found(info)
        if len(found) < 2:
            return None
        at = holding_at(found, int(want.get("from") or 0)) if want.get("from") else found[0]
        no = lambda text, **more: {"ok": False, "message": text, **more}  # noqa: E731
        n = found.index(at)
        why = self._compute(st, found, fresh=not n, own=self._own(at) if n else [])
        if why:
            return no(why)
        if n:
            open_ = next((z for z in self._own(at) if self._by(z) not in ("stop", "found")), None)
            if open_:
                return no(f"{open_} is not where the stop would put it. Is it as it was found, or does the part sit against the stop?" if at["zeros"] else f"Where {open_} is after this turn is not known: find it first, with the probe or by hand", turn=n)
        self._read_zero(at["wcs"] or "G54")          # (it goes up in the offset that is active: _lift() in server.py)
        return None

    def may_go_on(self, st) -> str:
        """'' when the machine that waits at a turn may go on: the zero of what comes is set."""
        found = self.found(self.app.backend.program_info())
        h = self.waiting(st, found)
        missing = h and next((z for z in self._own(h) if self._by(z) not in ("stop", "found")), None)
        return f"Where {missing} is after this turn is not known: end the run here and find it" if missing else ""

    # ---- what the page asks for
    def action(self, st, act: str, req: dict) -> tuple[bool, str]:
        app, info = self.app, self.app.backend.program_info()
        found = self.found(info)
        if len(found) < 2:
            return False, "This program has no turns"
        if act == "turn_stop":
            h = self.waiting(st, found)
            if h is None:
                return False, "The machine is not waiting at a turn"
            stop = next((s for s in app._program_stops(info) if s["line"] == h["change"]), None)
            if stop is None or stop["why"]:
                return False, f"The run can't be ended here: {stop['why'] if stop else 'no tool comes in after this turn'}"
            app.runs.ask("measure", stop["tool"])
            app.backend.rewind()
            end = time.monotonic() + 4.0
            while not app._machine_idle(app.backend.poll()):
                if time.monotonic() > end:
                    return False, "The machine did not stop"
                time.sleep(0.05)
            app._from = {"tool": stop["tool"], "line": stop["line"], "version": info.get("version")}
            for z in self._own(h):
                self._set[z] = {"at": None, "by": "open"}
            why = app.air.broken_off()
            if why:
                return False, why
            return (True, f"The run is ended at the turn. Now find the zero of {h['wcs']}") if self._read_zero(h["wcs"]) else (False, f"{h['wcs']} could not be made the active zero")
        if not app._machine_idle(st):
            return False, "The machine is running"
        try:
            h = found[int(req.get("holding"))]
        except (TypeError, ValueError, IndexError):
            return False, "Which holding?"
        if act == "turn_from":
            app._again = None
            stop = next((s for s in app._program_stops(info) if s["line"] == h["change"]), None)
            if h["stop"] and (stop is None or stop["why"]):
                return False, stop["why"] if stop else "No tool comes in after this turn"
            app._from = {"tool": stop["tool"], "line": stop["line"], "version": info.get("version")} if h["stop"] else None
            return True, question(h)
        reason = app._motion_safety_reason(st, "set a zero")
        if reason:
            return False, reason
        if act == "turn_zero" and req.get("how") == "stop":
            for z in self._own(h):
                self._set.pop(z, None)
            if not h["zeros"]:
                return False, "Its place against the stop can't be computed: find it with the probe or by hand"
            why = self._compute(st, found, fresh=False)
            return not why, why or f"{h['wcs']} is set against the stop"
        if act == "turn_zero" and req.get("how") == "found":
            # (each vise's own zero is taken as it stands in its offset)
            off, computed = None, {z["wcs"]: (z["of"], z["add"]) for z in h["zeros"]}
            self._base = {n: v for n in {z["of"] for z in h["zeros"]} if (v := self._read_zero(n))}
            for name in reversed(self._own(h)):
                now = self._read_zero(name)
                if now is None:
                    return False, f"{name} can't be read"
                if name in computed and (base := self._read_zero(computed[name][0])):
                    off = tuple(a - b - c for a, b, c in zip(now, base, computed[name][1]))
                self._set[name] = {"at": now, "by": "found"}
                self._wrote[name] = tuple(now)
            self._read_zero(h["wcs"])
            said = off_words(off, str(st.program_units or "").lower().startswith("mm")) if off else ""
            far = off and max(abs(v) for v in off) > 0.1
            return True, f"{h['wcs']} is taken as it was found" + (f", {said} from where it was thought to be{'. Is it seated?' if far else ''}" if said else ", where it was thought to be" if off else "")
        return False, f"unknown action '{act}'"
