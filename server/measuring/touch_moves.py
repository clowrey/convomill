"""Moves that end where something touches: what every cycle with LinuxCNC's probe input is made of. touch_probe.py (zero with a touch
probe) and tool_setter.py (a tool's length on a setter) are built on it, and so is whatever else is to be measured that way.

  Halt      the cycle ends here, and nothing is written
  Moves     the list of single moves: a protected way (go), a touch made twice (touch), the short step back (step_back)
  Rig       one move after the other by MDI, with the guards: E-stop, power, Stop, the spindle, the home are looked at all the while
  Finder    the console's side: the finger test, what is refused, the thread, and that nothing is written before all is found

LinuxCNC makes every move and every stop. Two kinds of moves are used:

  G38.3   to a place, or until the input comes on: LinuxCNC itself stops there within a cycle of its servo thread. All ways
          between the touches are such moves too; a touch on the way ends the cycle.
  G1      only the short step back from what was just touched, along the way it came.

While a cycle runs the console takes the machine for busy (backend.probing), so nothing else can move it between two moves; every stop
of the console ends the cycle. Places are machine coordinates in inches here; Rig turns them into what LinuxCNC reads."""
from __future__ import annotations

import json
import math
import os
import re
import sys
import threading
import time
from pathlib import Path

import pretend_block

FAST, SLOW, GO = 10.0, 2.0, 30.0       # inches a minute: to find something, for the touch that counts, from place to place
BACK = 0.05                            # the step back from a touch
AGREE = 0.01                           # the quick and the slow touch may differ by this
NEAREST = 0.012                        # LinuxCNC refuses a G38 that is shorter than 0.01


class Halt(Exception):
    """The cycle ends here and nothing is set."""


def _n(v: float) -> str:
    return f"{v:.3f}".rstrip("0").rstrip(".") if abs(v) >= 5e-4 else "0"


def number(v, lo: float, hi: float):
    """v as a number from lo to hi, else None"""
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not lo <= v <= hi:
        return None
    return float(v)


class Moves:
    """rig: moves the machine (Rig below, or a pretend one in the tests); say(text): what it does now; show(inches): a length in the
    operator's units."""
    WHO = "The probe"                      # what is touched with, for the messages
    APART = "Is something loose, or is the block not clamped?"
    FURTHER = "Clamp the block further in"

    def __init__(self, rig, say=lambda text: None, show=lambda v: f"{_n(v)} in"):
        self.rig, self.say, self.show = rig, say, show

    def _to(self, target: dict, feed: float):
        """A protected move: where it touched, or None when it got there."""
        pos = self.rig.pos()
        if self.rig.touching():
            raise Halt(f"{self.WHO} still says it touches something")
        if math.dist([pos["XYZ".index(a)] for a in target], list(target.values())) < NEAREST:
            self.rig.move(target, min(feed, FAST), guard=False)
            return None
        return self.rig.move(target, feed, guard=True)

    def go(self, what: str = "It touched something on the way", feed: float = GO, **target) -> None:
        for axis, to in target.items():
            i = "XYZ".index(axis)
            at = self.rig.pos()[i]
            hit = self._to({axis: to}, feed)
            if hit is not None:
                self.step_back(axis, 1 if to > at else -1, at)
                raise Halt(what)

    def step_back(self, axis: str, sign: int, start: float | None) -> None:
        """From a touch made going to sign, BACK the way it came (start: not further than where that way began)."""
        i = "XYZ".index(axis)
        at = self.rig.pos()[i]
        to = at - sign * BACK
        if start is not None:
            to = max(to, start) if sign > 0 else min(to, start)
        self.rig.move({axis: to}, FAST, guard=False)

    def touch(self, axis: str, sign: int, reach: float, tight: bool = False, nothing: str = "") -> float:
        """Where the tip's middle is (for Z its end) when it touches going to sign, at most reach away. It ends a step back from there.
        tight: in a hole, where there may be no room for a step back past the start."""
        start = self.rig.pos()["XYZ".index(axis)]
        hit = self._to({axis: start + sign * reach}, FAST)
        if hit is None:
            self.go(**{axis: start})
            raise Halt(nothing or f"Nothing was touched within {self.show(reach)}")
        return self.slowly(axis, sign, hit["XYZ".index(axis)], start, tight)

    def slowly(self, axis: str, sign: int, first: float, start: float, tight: bool = False) -> float:
        """The touch that counts, after a quick one at first, on a way that began at start."""
        self.step_back(axis, sign, start if tight else None)
        hit = self._to({axis: first + sign * BACK}, SLOW)
        if hit is None:
            self.go(**{axis: start})
            raise Halt("The second, slow touch did not come. Is something loose?")
        second = hit["XYZ".index(axis)]
        self.step_back(axis, sign, start if tight else None)
        if abs(second - first) > AGREE:
            raise Halt(f"The two touches are {self.show(abs(second - first))} apart. {self.APART}")
        return second

    def room(self, **need) -> None:
        """need: axis -> (lowest, highest) place of the cycle."""
        for axis, (lo, hi) in need.items():
            a, b = self.rig.limits()[axis]
            if lo < a + 0.01 or hi > b - 0.01:
                raise Halt(f"{axis} would go past the end of its travel: it needs {self.show(max(a + 0.01 - lo, hi - b + 0.01))} more. {self.FURTHER}")


# ---------------------------------------------------------------------- LinuxCNC
class Rig:
    """One move after the other by MDI, on a command and a status channel of its own: the console goes on reading the machine, and a
    stop is seen here at once. Places in inches on the machine."""

    def __init__(self, backend, stopped: threading.Event):
        import linuxcnc
        self.l, self.stat, self.cmd = linuxcnc, linuxcnc.stat(), linuxcnc.command()
        self.backend, self.stopped = backend, stopped
        self.k = 25.4 if getattr(backend, "ini_is_metric", False) else 1.0          # machine units in an inch
        self._limits = None

    @staticmethod
    def connected() -> bool:
        """False when nothing in HAL drives motion.probe-input. What can't be found out counts as connected: the finger test follows."""
        try:
            import hal
            return bool(hal.pin_has_writer("motion.probe-input"))
        except Exception:
            return True

    def look(self):
        self.stat.poll()
        return self.stat

    def pos(self) -> list[float]:
        return [float(v) / self.k for v in self.look().actual_position[:3]]

    def touching(self) -> bool:
        return bool(self.look().probe_val)

    def limits(self) -> dict:
        if self._limits is None:
            s = self.look()
            self._limits = {a: (float(s.axis[i]["min_position_limit"]) / self.k, float(s.axis[i]["max_position_limit"]) / self.k) for i, a in enumerate("XYZ")}
        return self._limits

    def why_not(self) -> str:
        """What the settings now in force would spoil."""
        s = self.look()
        if abs(float(s.rotation_xy)) > 1e-6:
            return "The work offset is turned (G10 R): nothing can be measured with that"
        if any(int(g) in (410, 411, 420, 421) for g in s.gcodes):
            return "Cutter compensation is on: press Reset first"
        if float(s.feedrate) <= 0.01:
            return "The feed is turned down to 0 %"
        return ""

    def feed(self) -> float:
        """the F in force, in the program's units"""
        return float(self.look().settings[1])

    def abort(self) -> None:
        self.cmd.abort()
        end = time.monotonic() + 3
        while time.monotonic() < end:
            s = self.look()
            if s.interp_state == self.l.INTERP_IDLE and s.inpos and abs(s.current_vel) < 1e-6:
                return
            time.sleep(0.01)

    def restore(self, modes, feed: float) -> None:
        """The settings that move() changed, as they were before: G91, G93, G95 and the feed."""
        s = self.look()
        if s.estop or s.task_state != self.l.STATE_ON or s.task_mode != self.l.MODE_MDI:
            return
        words = ["G80"] + [w for g, w in ((910, "G91"), (930, "G93"), (950, "G95")) if g in modes]        # G80: else a line typed next, X1 alone, would be a probe's move
        if feed > 0 and 930 not in modes and 950 not in modes:
            words.append(f"F{feed:.4f}")
        self.cmd.mdi(" ".join(words))
        self.cmd.wait_complete(1)

    def _watch(self, s) -> None:
        if s.estop or s.task_state != self.l.STATE_ON:
            raise Halt("The E-stop or the power went off")
        if self.stopped.is_set() or s.paused:
            self.abort()
            raise Halt("Stopped")
        if s.spindle[0]["direction"] or s.spindle[0]["enabled"]:
            self.abort()
            raise Halt("The spindle was started")
        if s.task_mode != self.l.MODE_MDI:
            self.abort()
            raise Halt("The machine was used from somewhere else")
        if not all(s.homed[:3]):
            self.abort()
            raise Halt("The machine lost its home")

    def move(self, target: dict, feed: float, guard: bool, code: str = "G38.3"):
        """Go there; where it touched when guard (G38.3) and it did, else None. code: G38.5 goes until the probe lets go (check_machine.py)"""
        s = self.look()
        self._watch(s)
        mm = s.program_units == 2                                          # the numbers are read in the program's units
        unit = (25.4 if mm else 1.0) / self.k                              # of a machine unit
        words = []
        for axis, to in target.items():
            i = "XYZ".index(axis)
            words.append(f"{axis}{(to * self.k - s.g5x_offset[i] - s.g92_offset[i] - s.tool_offset[i]) * unit:.6f}")
        f = feed / max(1.0, float(s.feedrate)) * (25.4 if mm else 1.0)     # a feed turned up does not make it quicker than said
        errors = getattr(self.backend, "_error_total", 0)
        way = math.dist([float(s.actual_position["XYZ".index(a)]) / self.k for a in target], list(target.values()))
        self.cmd.mdi(f"G90 G94 {code if guard else 'G1'} {' '.join(words)} F{f:.4f}")
        serial, left, last, sent = self.cmd.serial, way / feed * 60 * 1.5 + 5, time.monotonic(), time.monotonic()
        while True:
            time.sleep(0.004)
            s = self.look()
            self._watch(s)
            if s.echo_serial_number >= serial and s.state != self.l.RCS_EXEC and s.interp_state == self.l.INTERP_IDLE and s.inpos and s.queue == 0:
                break
            now = time.monotonic()
            left, last = left - (now - last) * min(1.0, max(0.0, float(s.feedrate))), now
            if left < 0 or (s.echo_serial_number < serial and now - sent > 5):
                self.abort()
                raise Halt("The machine did not get there in time")
        if s.state == self.l.RCS_ERROR or getattr(self.backend, "_error_total", 0) != errors:
            raise Halt(self._said().rstrip("."))
        if guard and s.probe_tripped:
            return [float(v) / self.k for v in s.probed_position[:3]]
        if any(abs(float(s.actual_position["XYZ".index(a)]) / self.k - to) > 0.002 for a, to in target.items()):
            raise Halt("The machine stopped before it got there")
        return None

    def _said(self) -> str:
        self.backend.poll()                                                # (it reads LinuxCNC's messages)
        errors = self.backend._recent_errors(1)
        return f"LinuxCNC says: {re.sub(r'^(OP ERR|ERROR): ', '', errors[-1])}" if errors else "LinuxCNC refused the move"


# ---------------------------------------------------------------------- in the console
class Finder:
    """What measures with the probe input, in the console. app: server.WebConsole. It keeps one of each kind (app.finders), calls tick()
    every pass, stop() at every stop and rehomed() at HOME, and hands their buttons over as {"action": NAME, "do": ...}.

    A cycle is begun by _begin(): moves() runs in a thread of its own and gives what it found, or raises Halt; then finish(found), with the
    console held still, writes it and gives (went well, what to say)."""
    NAME = "probe"
    THIS = "The probe"
    BUSY = "The probe is measuring"
    UNSET = "The zero was not set"              # finish() broke off
    KEPT = "Nothing was changed."               # said after a cycle that did not end well

    def __init__(self, app):
        self.app = app
        self.stopped = threading.Event()
        self.busy = False
        self.text = ""                     # what it does now
        self.done: dict | None = None      # how the last one ended: {n, ok, text, and more() when it went well}
        self.n = 0
        self.wait: dict | None = None      # measured, but far from what was expected: set only when the operator says so
        self.seen = self._was_on = False   # the input went on and off: it is connected and works
        self._looked, self._has_pretend = -math.inf, False
        self._show_mm = False
        self.rig_of = Rig                  # (the tests put a pretend one here)

    # ---- small things
    def _mm(self) -> bool:
        return str(self.app.backend.poll().program_units or "").lower().startswith("mm")

    def show(self, v: float) -> str:
        return f"{v * 25.4:.2f} mm" if self._show_mm else f"{v:.4f}".rstrip("0").rstrip(".") + " in"

    def k(self) -> float:
        """machine units in an inch"""
        return 25.4 if getattr(self.app.backend, "ini_is_metric", False) else 1.0

    def _stops(self) -> list[dict]:
        return self.app._program_stops(self.app.backend.program_info())

    def _pretend(self) -> bool:
        """The simulator's pretend probe is there. (Looked for once in ten seconds.)"""
        now = time.monotonic()
        if now > self._looked + 10:
            # (HAL is asked only where the console has a part in it already: without a HAL to talk to the question never comes back)
            self._looked, self._has_pretend = now, getattr(self.app.backend, "_hal", None) is not None and pretend_block.there()
        return self._has_pretend

    @staticmethod
    def read(path: Path) -> dict:
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            raw = {}
        return raw if isinstance(raw, dict) else {}

    @staticmethod
    def write(path: Path, data: dict) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(path.name + ".tmp")
        tmp.write_text(json.dumps(data), encoding="utf-8")
        os.replace(tmp, path)

    @staticmethod
    def _spins(st) -> str:
        return "The spindle turns: stop it first" if str(st.spindle_dir or "STOP") != "STOP" else ""

    def stop(self) -> None:
        """Any stop of the console. At once, from any thread."""
        self.stopped.set()

    def rehomed(self) -> None:
        """HOME gives the machine's places new numbers: what was measured before means nothing any more."""
        self.wait = None

    def _finger(self, st, may: bool) -> None:
        """The finger test, every pass of the console: the input goes on and off while it may be tested."""
        if not may:
            self._was_on = False
        elif getattr(st, "probe_on", False):
            self._was_on = True
        elif self._was_on:
            self.seen, self._was_on = True, False

    # ---- a cycle
    def _unwired(self, st, first: str) -> str:
        """Why the input can't be trusted now; first: how the finger test is made."""
        if not self.rig_of.connected():
            return f"{self.THIS.replace('The ', 'No ')} is connected: nothing in HAL drives motion.probe-input"
        if getattr(st, "probe_on", False):
            return f"{self.THIS} already says it touches something"
        return "" if self.seen else f"{first} first: the light here must go on and off"

    def _begin(self, st, moves, finish, mm=None) -> tuple[bool, str]:
        """Everything was looked at: start. moves(rig) -> what it found; mm: as the page shows lengths."""
        be = self.app.backend
        rig = self.rig_of(be, self.stopped)
        why = rig.why_not()
        if why:
            return False, why
        ensure = getattr(be, "_ensure_mode", None)
        if ensure and not ensure(rig.l.MODE_MDI):
            return False, "The machine does not take the move"
        args = (rig, moves, finish, tuple(st.active_gcodes or ()), rig.feed())
        self._show_mm = mm if isinstance(mm, bool) else self._mm()
        self.wait, self.done, self.busy, self.text = None, None, True, "Starting"
        be.probing = True
        threading.Thread(target=self._work, args=args, name=f"dp-web-{self.NAME}", daemon=True).start()
        return True, self.BUSY

    def _say(self, text: str) -> None:
        self.text = text

    def more(self) -> dict:
        """what a page is told with a good end"""
        return {}

    def _end(self, ok: bool, text: str) -> None:
        self.n += 1
        self.done = {"n": self.n, "ok": bool(ok), "text": text, **(self.more() if ok else {})}
        self.text = ""
        with self.app.core._lock:
            self.app.core._log(f"{self.NAME.capitalize()}: {text}")
            self.app.core._bump()
        self.app.core.notify_change()

    def _work(self, rig, moves, finish, modes: tuple, feed: float) -> None:
        found, why = None, ""
        try:
            found = moves(rig)
        except Halt as e:
            why = str(e)
        except Exception as e:                   # the machine is left where it is
            print(f"[convomill-web] {self.NAME}: {type(e).__name__}: {e}", file=sys.stderr)
            why = f"The cycle failed ({type(e).__name__})"
        try:
            if why:
                rig.abort()
            rig.restore(modes, feed)
        except Exception as e:
            print(f"[convomill-web] {self.NAME}: {type(e).__name__}: {e}", file=sys.stderr)
        # it is written before anybody else can have the machine
        with self.app._lock:
            self.app.backend.probing = self.busy = False
            if found is not None and self.stopped.is_set():
                found, why = None, "Stopped"
            ok, text = False, f"{why}{'' if why.endswith('?') else '.'} {self.KEPT}"
            if found is not None:
                try:
                    ok, text = finish(found)
                except Exception as e:
                    print(f"[convomill-web] {self.NAME}: {type(e).__name__}: {e}", file=sys.stderr)
                    text = f"{self.UNSET} ({type(e).__name__}): look at it before you cut"
            self._end(ok, text)
