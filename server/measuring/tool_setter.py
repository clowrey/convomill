"""A tool's length from a tool setter: a switch on the table, or a loose plate on the block with a wire, that LinuxCNC's probe input sees.
The tool goes down on it, once quickly and once slowly, and the console works its length out. The moves, the guards and the thread are
those of touch_moves.py; which lengths are known is kept by tool_lengths.py.

THE ARITHMETIC. Heights are Z of the machine; the spindle's nose is at P, and tool T hangs L(T) below it. How much that is nobody knows.
The tool table holds z(T), and the control shows  Z = P - W - z(T),  W being the work offset.

  Z zero is set with tool R at the height S:      W = S + L(R) - z(R)
  so with that zero a tool shows its point rightly when      z(T) = L(T) + c,      c = z(R) - L(R)
  c is the same for all tools that were measured against one another. That is what tool_lengths.py calls a set.

A loose plate, h thick, on a surface that is at Z a in the program. The tool touches it with the nose at P, and is to show a + h there:
      z(T) = P - W - (a + h)
  Nothing has to be known but the present zero. The same touch can set the zero itself:  W = P - z(T) - (a + h).

A setter that stands on the table, its top at the height H, which nobody knows either. Tool T touches it at P(T) = H + L(T), so
      z(T) = P(T) - E,      E = H - c
  E is the setter's own number: where a tool of length 0 in the table would touch it. Neither the block nor the work offset is in it. One
  tool whose z is known in this set gives it, by touching the setter once: E = P(R) - z(R). That ties the setter to the set, and so to
  the block that Z zero was set on. From then on every tool needs one touch.

When E ends:
  a new set   Z zero set with a tool nothing was known of, typed in, or lost: c is another one. (Set with a tool of the same set, for the
              next block, it is not: c stays, only W is new.)
  a new home  H is counted from another place, and so are the setter's X and Y: the first tool is looked at before it goes down
  a new place of the setter, or another setter: H is another one
It is kept with the number of its set, beside the lengths (ToolLengths.tie), so that one can't outlive the other. Without it no length is
worked out: the tool that is known is asked to touch the setter first, and where there is none, one is measured by hand.
A touch probe can't tie it: a probe trips where it touches, a setter's switch a little lower, and that little would be in every length.

Nor can a tool whose length was only taken from the table on somebody's word (tool_trust): the others would inherit a wrong one.

HOW FAR DOWN. A switch that fails would not stop the tool. So the setter is tested with a finger first, and the tool never goes further
down than NEAR below the place where the same tool touched the last time. One that was never there, or that did not touch there, is brought
to within LOOK above it by hand, and goes that far at most. All ways across are at the top of Z's travel; what stands higher there than
the tool's point is not known here, so the page says what is known, and the operator looks. A cutter that runs into a clamp stops nothing.
Where tools do not stay in their holders, one that comes back sticks out a bit more or less than the last time: it needs more room over the
setter to go there by itself (LOOSE), and feels its way for longer (FEEL).

WHERE IT TOUCHES. A drill, a ball, a point, and any tool that is narrower than the setter's top: with its middle. A wide cutter is hollow in
its middle: it stands beside, so that its rim is over the setter, one tooth turned there by hand. What has its cutting edge neither at its
lowest end nor at its rim (saws, boring heads, fly cutters) is measured by hand. The spindle never turns.

Places are machine coordinates in inches, lengths in the tool table and E in the machine's units. Tried on LinuxCNC's own motion with a
pretend setter (tests/linuxcnc/run-probe-check.sh setter), never on a real machine.
"""
from __future__ import annotations

import math
import re
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import pretend_block
import settings
from ai_bridge import read_axis_limits
from tool_profile import parse_tool_profile, tool_use
from touch_moves import BACK, FAST, GO, SLOW, Finder, Halt, Moves, number
from touch_probe import turns_spindle

SETTER_FILE = settings.folder("web") / "setter.json"
# {kind: fixed | plate, d: how wide its top is, thick: the plate, side: where wide cutters stand, limit; x, y: its place; fresh: seen there since
#  the machine was homed; last: {tool: the nose when it last touched}; top: a pretend one's}, inches

OVER = 60.0            # inches a minute, across and up at the top of Z's travel
LOOK = 0.5             # so far it goes down when nothing is known of the tool's length
NEAR = 0.3             # so far above the last touch it begins to feel its way, and so far below it is the end
EDGE = 0.04            # so much of the setter's top is left all round a tool that stands on its middle
RIM = 0.03             # a wide cutter: the setter's middle is so far inside its rim
OFF = 0.03             # it stands over the setter when it is this near to its middle
LOOKED = 0.3           # the same when somebody looked, after a new home
ROOM, LOOSE = 0.5, 2.0 # so far above the setter the point has to be on the way there; when the tool was out of its holder since
FEEL = 1.0             # as NEAR above, for such a tool
LIMIT = 0.005          # "as long as before" (changed on the page)
SIDES = {"left": (-1, 0), "right": (1, 0), "front": (0, -1), "back": (0, 1)}
NUMBERS = {"over": OVER, "go": GO, "fast": FAST, "slow": SLOW, "look": LOOK, "near": NEAR, "back": BACK, "looked": LOOKED}
_BY_HAND = ((r"probe|indicator|edge\s*finder", "is no cutter"), (r"fly\s*-?\s*cutter|boring|\bbore\b", "has a single edge at its side"), (r"slitting|\bsaw\b|wood\s*ruff|key\s*-?\s*(?:seat|way)", "may have a screw or a stub below its teeth"),
            (r"counter\s*-?\s*bore", "may have a pilot below its edges"), (r"corner\s*-?\s*round|knurl", "does not cut with its lowest end"))


def how(comment: str, dia: float, d: float) -> tuple[str, float, str]:
    """Where a tool of this width touches a setter whose top is d wide: (mid | side | hand, how far beside, why by hand)."""
    text = str(comment or "")
    if not dia > 0:
        return "hand", 0.0, "has no diameter in the tool table"
    for words, why in _BY_HAND:
        if re.search(words, text, re.I):
            return "hand", 0.0, why
    p, wide = parse_tool_profile(text, dia), d - 2 * EDGE
    use = tool_use(text, p["shape"])
    if p["shape"] == "ball" or dia <= wide:
        return "mid", 0.0, ""
    if p["shape"] == "drill" or use in ("spot", "engrave"):
        return ("hand", 0.0, "has its lowest edges beside its middle") if re.search(r"insert|indexable|u\s*-?\s*drill|core", text, re.I) else ("mid", 0.0, "")
    if p["shape"] == "chamfer":
        return ("mid", 0.0, "") if p["tip_dia"] <= wide else ("hand", 0.0, "has an end that is wider than the setter")
    if use == "tap" or re.search(r"ream", text, re.I):
        return "hand", 0.0, "is wider than the setter"
    return "side", dia / 2 - max(RIM, p["corner_radius"]), ""


class Missed(Halt):
    """It went down as far as it may, and nothing was there."""


class Cycle(Moves):
    WHO = "The setter"
    APART = "Is there a chip on the setter, or is the tool loose?"
    FURTHER = "Put the setter further in"

    def top(self) -> float:
        return self.rig.limits()["Z"][1] - 0.01

    def up(self) -> None:
        self.say("Up, to the top of its travel")
        self.go(Z=self.top(), feed=OVER)

    def over(self, x: float, y: float) -> None:
        if self.rig.pos()[2] < self.top() - 0.05:
            raise Halt("It is not at the top of its travel")
        self.room(X=(x, x), Y=(y, y))
        self.say("Across, to the setter")
        self.go("The setter was touched on the way", feed=OVER, X=x)
        self.go("The setter was touched on the way", feed=OVER, Y=y)

    def down(self, last: float | None, near: float = NEAR) -> float:
        """Where the tool touches. last: where it did the last time, None: nothing is known, somebody brought it near. near: so far above
        that it begins to feel its way"""
        self.say("Down to the setter")
        start = self.rig.pos()[2]
        if last is not None and start > last + near + BACK:
            hit = self._to({"Z": last + near}, GO)
            if hit is not None:                      # longer than it was
                return self.slowly("Z", -1, hit[2], start)
        z = self.rig.pos()[2]
        low = max(z - LOOK if last is None else last - NEAR, self.rig.limits()["Z"][0] + 0.02)
        if z - low < BACK:
            raise Halt("Z is at the end of its way down" if last is None or low > last else "The tool is lower already than where it touched the last time")
        hit = self._to({"Z": low}, FAST)
        if hit is None:
            self.go(Z=z)
            raise Missed(f"Nothing was touched within {self.show(z - low)}" if last is None else f"It did not touch where it did the last time, nor {self.show(NEAR)} further down")
        return self.slowly("Z", -1, hit[2], z)


class ToolSetter(Finder):
    """Its buttons: {"action": "setter", "do": settings | here | start | stop | take | drop | away}. away: the plate was taken from the block. start: {tool, what: length (its length), tie (this
    tool's length is known: it gives the setter its number), check (is it still as long?), zero (Z zero, with a plate); way: what the
    page said would move, up | over | down | all; at: Z of what the plate lies on; tooth: one is turned over the setter}"""
    NAME = "setter"
    THIS = "The setter"
    BUSY = "The tool is being measured"
    UNSET = "The length was not set"

    def __init__(self, app):
        super().__init__(app)
        self._set: dict | None = None
        self._hows: dict = {}
        self._in = 0                       # the tool that was in at the last look
        self._missed: set[int] = set()     # did not touch where they did before: brought near by hand the next time
        self._more: dict = {}
        self.left = False                  # the plate is still on the block, and its clip on the tool
        self._pretend_short: dict[int, float] = {}
        self._limit = (15.0, -math.inf)

    # ---- what is known of the setter
    def settings(self) -> dict:
        if self._set is None:
            raw = self.read(SETTER_FILE)
            kind, d, thick = raw.get("kind"), number(raw.get("d"), 0.1, 6), number(raw.get("thick"), 0.001, 6)
            ok = kind in ("fixed", "plate") and d and (kind == "fixed" or thick)
            place = {a: number(raw.get(a), -1000, 1000) for a in "xy"}
            last = raw.get("last") if isinstance(raw.get("last"), dict) else {}
            self._set = {"kind": kind if ok else "", "d": d or 0.0, "thick": thick or 0.0, "side": raw.get("side") if raw.get("side") in SIDES else "right",
                         "limit": number(raw.get("limit"), 0.0002, 0.2) or LIMIT, **(place if None not in place.values() else {"x": None, "y": None}),
                         "fresh": raw.get("fresh") is True, "last": {k: float(v) for k, v in last.items() if str(k).isdigit() and number(v, -1000, 1000) is not None}, "top": number(raw.get("top"), -1000, 1000) or 0.0}
        return self._set

    def _keep(self, **said) -> None:
        self._set = {**self.settings(), **said}
        self.write(SETTER_FILE, self._set)

    def _now(self, st) -> SimpleNamespace:
        """The machine and its lengths at one look, so that a page's list of tools reads them once. at: the nose, top: how high Z goes, inches;
        z: what the table says, tie: the setter's number, zero: the present Z zero, all in the machine's units."""
        app, k = self.app, self.k()
        rows = {int(e.tool): e for e in app.backend.read_tool_table()}
        lens, zero = app._tool_lengths(st), app._z_zero(st)
        now = time.monotonic()
        if now > self._limit[1] + 10:
            self._limit = (float(read_axis_limits(getattr(app.backend, "ini_path", None)).get("Z", (-15.0, 15.0))[1]), now)
        return SimpleNamespace(st=st, k=k, rows=rows, z={0: 0.0, **{n: float(e.z_offset) for n, e in rows.items()}}, lens=lens, zero=zero, stops=self._stops(),
                               tie=lens.tied(zero) if self.settings()["kind"] == "fixed" else None, at=[float(v) / k for v in st.pos_mach], top=self._limit[0] / k - 0.01)

    def _row(self, w, tool: int) -> dict:
        """this tool's change in the program, or a plain one"""
        return self.app._stop_of(w.stops, tool, self.app._from["line"] if self.app._from else 0)

    def _known(self, w, tool: int) -> bool:
        return w.lens.known(tool, w.z.get(self._row(w, tool)["h"]), w.zero)

    def _last(self, w, tool: int) -> float | None:
        """Where the nose will be, inches, when this tool touches the setter; None: nobody knows."""
        s = self.settings()
        if s["kind"] != "fixed" or not s["fresh"] or tool in self._missed:
            return None
        if w.tie is not None and self._known(w, tool):
            return (w.tie + w.z[self._row(w, tool)["h"]]) / w.k
        return s["last"].get(str(tool))

    def _stays(self, w, tool: int) -> bool:
        """It sticks out as it did when it was last measured."""
        return w.lens.holders or self._known(w, tool)

    def _how(self, w, tool: int) -> tuple[str, float, str]:
        last = self._last(w, tool)
        if last is not None and self._stays(w, tool) and w.top - last < 0.1:
            return "hand", 0.0, "is so long that it does not get over the setter"
        row = w.rows.get(tool)
        if row is None:
            return "hand", 0.0, "is not in the tool table"
        if tool == self.app.probe.settings()["tool"]:
            return "hand", 0.0, "is the touch probe"
        key = (str(row.comment or ""), float(row.diameter or 0), self.settings()["d"])
        if key not in self._hows:
            way, off, why = how(key[0], key[1], key[2] * w.k)          # (the words of the table are in its own units)
            self._hows[key] = way, off / w.k, why
        return self._hows[key]

    def _target(self, w, tool: int) -> tuple[float, float]:
        s, off = self.settings(), self._how(w, tool)[1]
        return tuple(s[a] + off * SIDES[s["side"]][i] for i, a in enumerate("xy"))

    def _next(self, w, tool: int) -> str:
        """What would move now: up, over, down (from where it stands), all three, or hand."""
        s, way = self.settings(), self._how(w, tool)[0]
        if way == "hand":
            return "hand"
        if s["kind"] == "plate":
            return "down"
        last = self._last(w, tool)
        if way == "mid" and last is not None and w.top - last >= (ROOM if self._stays(w, tool) else LOOSE):
            return "all"
        if math.dist(w.at[:2], self._target(w, tool)) <= (OFF if s["fresh"] else LOOKED):
            return "down"
        return "over" if w.at[2] >= w.top - 0.02 else "up"

    def _about(self, w, tool: int) -> dict:
        way, _off, why = self._how(w, tool)
        out = {"how": way, "next": self._next(w, tool), "why": why, "ties": self._known(w, tool) and w.lens.touched(tool)}
        last = self._last(w, tool)
        if last is not None:
            over = w.top - last                        # its point is so far above the setter when Z is at the top
            out["above"] = round(over, 2)
            if w.tie is not None:                      # and at this height in the program
                out["tip"] = round(over + (w.tie - w.zero[1]) / w.k, 2)
        return out

    def state(self, st) -> dict:
        real, s = self.app._is_real(st), self.settings()
        out = {"can": real, "kind": s["kind"], "d": s["d"], "thick": s["thick"], "side": s["side"], "limit": s["limit"], "placed": s["x"] is not None, "fresh": s["fresh"], "how": NUMBERS,
               "on": bool(getattr(st, "probe_on", False)), "tested": self.seen, "busy": self.busy, "text": self.text, "done": self.done, "ask": self.wait["text"] if self.wait else "", "left": self.left, "tied": False, "tools": {}}
        if real and s["kind"]:
            w = self._now(st)
            out.update(pretend=self._pretend(), tied=w.tie is not None)
            if s["kind"] == "plate" or s["x"] is not None:
                some = dict.fromkeys([*(q["tool"] for q in w.stops[:200]), int(st.tool_in_spindle or 0)])
                out["tools"] = {str(n): self._about(w, n) for n in some if n > 0}
        return out

    def tick(self, st) -> None:
        if getattr(self.app.backend, "probing", False) or not self.settings()["kind"]:
            self._was_on = False
            return
        tool, was = int(st.tool_in_spindle or 0), self._in
        self._in = tool
        if not st.machine_on or (self.settings()["kind"] == "plate" and tool != was):       # (the wire is clipped to the tool)
            self.seen = False
        self._finger(st, st.machine_on and self.app._machine_idle(st) and not (tool and tool == self.app.probe.settings()["tool"]))
        if not st.all_homed:
            self._moved_home()

    def _moved_home(self) -> None:
        self.wait = None
        if self.settings()["fresh"]:
            self._note(fresh=False)

    def _note(self, **said) -> None:
        """_keep(), and when that can't be written: for as long as the service runs"""
        try:
            self._keep(**said)
        except OSError as e:
            print(f"[convomill-web] setter: not kept: {e}", file=sys.stderr)

    def rehomed(self) -> None:
        super().rehomed()
        self._moved_home()
        st = self.app.backend.poll()
        if self.app._is_real(st) and self.app._tool_lengths(st).unhomed():
            self.app._save_lengths(st)

    def other_cutter(self, tool: int) -> None:
        """Another one is under this number: how long it is nobody knows."""
        self._missed.add(int(tool))
        if str(tool) in self.settings()["last"]:
            self._note(last={n: v for n, v in self.settings()["last"].items() if n != str(tool)})

    def hinders(self, st, spindle: bool = False, typed: str | None = None, rest: bool = False) -> str:
        """Why the spindle, or a program, or a line that was typed in, is not to be started: as touch_probe's."""
        if not self.left or not self.app._is_real(st) or st.paused or st.tool_change or (typed is not None and not turns_spindle(typed)):
            return ""
        return "The setter's plate is still on the block, and its clip on the tool. Take both away and say so: Get ready"

    # ---- the buttons
    def action(self, st, req: dict) -> tuple[bool, str]:
        act = req.get("do")
        if act == "stop":
            self.stop()
            return True, "Stopped"
        if getattr(self.app.backend, "probing", False):
            return False, self.BUSY
        if not self.app._is_real(st):
            return False, "This needs a machine with a tool setter"
        if act == "settings":
            return self._settings(st, req)
        if act == "away":
            self.left = False
            return True, "The plate is away"
        if act == "drop":
            self.wait = None
            return True, "Nothing was changed"
        why = self.app._motion_safety_reason(st, "use the setter") or self._spins(st)
        if why:
            return False, why
        if act == "here":
            return self._here(st)
        if act == "take":
            w, self.wait = self.wait, None
            if not w:
                return False, "There is nothing to set"
            ok, text = self._finish({**w["q"], "sure": True}, w["found"])
            self._end(ok, text)
            return ok, text
        if act == "start":
            return self._start(st, req)
        if act in ("finger", "plate", "break") and self._pretend():
            return self._play(st, act)
        return False, "What is the setter to do?"

    def _settings(self, st, req: dict) -> tuple[bool, str]:
        kind, d = req.get("kind"), number(req.get("d"), 0.2, 6)
        if kind not in ("fixed", "plate"):
            return False, "Is it fixed on the table, or a loose plate?"
        if d is None:
            return False, "How wide is its top? 0.2 to 6 in (5 to 150 mm)"
        thick = number(req.get("thick"), 0.001, 6) if kind == "plate" else 0.0
        if thick is None:
            return False, "How thick is the plate?"
        side, limit = req.get("side", "right"), number(req.get("limit", LIMIT), 0.0002, 0.2)
        if side not in SIDES:
            return False, "On which side do wide cutters stand?"
        if limit is None:
            return False, "How much shorter may a tool get? 0.0002 to 0.2 in (0.005 to 5 mm)"
        was = self.settings()
        same = kind == "fixed" == was["kind"]
        try:
            self._keep(kind=kind, d=d, thick=thick, side=side, limit=limit, **({} if same else {"x": None, "y": None, "fresh": False, "last": {}}))
        except OSError as e:
            return False, f"Not kept: {e}"
        self.seen, self.wait, self.left = False, None, False
        if not same:
            self._untie(st)
        return True, "Kept"

    def _untie(self, st) -> None:
        if self.app._tool_lengths(st).untie():
            self.app._save_lengths(st)

    def _here(self, st) -> tuple[bool, str]:
        if self.settings()["kind"] != "fixed":
            return False, "A loose plate has no place of its own"
        x, y, z = (float(v) / self.k() for v in st.pos_mach)
        self._untie(st)
        self._missed.clear()
        try:
            self._keep(x=round(x, 5), y=round(y, 5), fresh=True, last={}, top=round(z - pretend_block.length(int(st.tool_in_spindle or 0)) - 0.35, 4) if self._pretend() else 0.0)
        except OSError as e:
            return False, f"Not kept: {e}"
        return True, "The setter's place is kept"

    def _play(self, st, act: str) -> tuple[bool, str]:
        """the simulator's own setter: pretend_block.py"""
        tool = int(st.tool_in_spindle or 0)
        if act == "finger":
            pretend_block.finger()
        elif act == "break":
            self._pretend_short[tool] = self._pretend_short.get(tool, 0.0) + 0.03
            return True, f"T{tool} is 0.03 in shorter now"
        else:
            x, y, z = (float(v) / self.k() for v in st.pos_mach)
            self._keep(top=round(z - self._pretend_long(tool) - 0.3, 4))
            self._plate = (x, y)
        return True, "A pretend plate lies there now" if act == "plate" else ""

    _plate = (0.0, 0.0)

    def _pretend_long(self, tool: int) -> float:
        return pretend_block.length(tool) - self._pretend_short.get(tool, 0.0)

    def _start(self, st, req: dict) -> tuple[bool, str]:
        self.stopped.clear()                 # (a stop from here on counts)
        app, be, s = self.app, self.app.backend, self.settings()
        what, tool, fixed = req.get("what"), req.get("tool"), s["kind"] == "fixed"
        if not s["kind"] or (fixed and s["x"] is None):
            return False, "Where is the setter? Show its place first"
        if isinstance(tool, bool) or not isinstance(tool, int) or not 0 < tool < 1000 or what not in ("length", "tie", "check", "zero"):
            return False, "Which tool, and what is to be measured?"
        if (what == "zero") == fixed and what != "length":
            return False, "Only a loose plate on the block can set Z zero" if fixed else "That needs a setter that is fixed on the table"
        if req.get("version") is not None and int(req["version"]) != int(be.program_version()):
            return False, "The program has changed: look at it again"
        w = self._now(st)
        way, _off, why = self._how(w, tool)
        if way == "hand":
            return False, f"T{tool} {why}: measure it by hand"
        row = self._row(w, tool)
        if not row["h"]:
            return False, f"This program uses no length for T{tool}: it can't be set"
        if row["wcs"] and row["wcs"] != int(st.g5x_index or 1):
            return False, f"This program is in {app._WCS_NAMES[row['wcs'] - 1]}, the machine is in {app._WCS_NAMES[int(st.g5x_index or 1) - 1]}: go to it first"
        at = number(req.get("at", 0.0), -40, 40)
        if at is None:
            return False, "How high is the surface that the plate lies on?"
        moves = self._next(w, tool)
        if req.get("way") != moves:
            return False, "It stands somewhere else now: look at it again"
        if way == "side" and moves == "down" and req.get("tooth") is not True:
            return False, "Turn the cutter by hand until one of its teeth is over the setter"
        if what in ("tie", "check") and int(st.tool_in_spindle or 0) != tool:
            return False, f"T{tool} is not in the spindle"
        why = self._unwired(st, "Press the setter with a finger" if fixed else "Touch the tool with the plate")
        if why:
            return False, why
        if what in ("tie", "check") and not self._known(w, tool):
            return False, f"The length of T{tool} is not known: measure it by hand first"
        if what == "tie" and not w.lens.touched(tool):
            return False, f"The length of T{tool} was taken from the tool table and not measured: measure one by hand first"
        if fixed and what != "tie" and w.tie is None:
            return False, "The setter is not tied to this Z zero yet: touch it once with a tool whose length is known"
        if int(st.tool_in_spindle or 0) != tool or what == "zero":
            ok, msg = be.tool_in(tool, row["h"])
            if not ok:
                return False, str(msg)
            st, self._in = be.poll(), tool
            if app._tool_lengths(st).spindle(tool):
                app._save_lengths(st)
            w = self._now(st)
        if self._pretend():
            pretend_block.setter({"x": s["x"], "y": s["y"]} if fixed else {"x": self._plate[0], "y": self._plate[1]}, s["d"], s["top"], self._pretend_long(tool), float(w.rows[tool].diameter or 0) / w.k if way == "side" else 0.0, w.k)
        self.left = not fixed
        q = {"what": what, "tool": tool, "h": row["h"], "way": moves, "at": at + s["thick"], "last": self._last(w, tool), "near": NEAR if self._stays(w, tool) else FEEL, "zero": w.zero, "tie": w.tie, "version": int(be.program_version()), "to": self._target(w, tool) if fixed else None}
        return self._begin(st, lambda rig: self._moves(rig, q), lambda found: self._finish(q, found), req.get("mm"))

    def _moves(self, rig, q: dict) -> dict:
        c = Cycle(rig, self._say, self.show)
        if q["way"] in ("up", "all"):
            c.up()
        if q["way"] in ("over", "all"):
            c.over(*q["to"])
        if q["way"] in ("up", "over"):
            return {}
        x, y, _z = rig.pos()
        try:
            z = c.down(q["last"], q["near"])
        except Missed as e:
            with self.app._lock:
                self.other_cutter(q["tool"])         # (as far as is known: the next time it is brought near by hand)
            if q["what"] == "check":
                c.go(Z=c.top())
                return {"missed": True}
            raise Halt(f"{e}. {'Is the tool shorter now, or broken? Else jog' if q['last'] is not None else 'Jog'} it nearer: its point less than {self.show(LOOK)} above the {'setter' if q['to'] else 'plate'}, over its middle") from None
        self._say("Back up")
        c.go(Z=c.top() if q["to"] else min(c.top(), z + 1.0), feed=OVER)
        return {"z": z, "x": x, "y": y}

    def _end(self, ok: bool, text: str) -> None:
        if self._pretend():
            pretend_block.setter_away()
        if self.settings()["kind"] == "plate":
            self.seen = False                # it is taken away now
        super()._end(ok, text)

    def more(self) -> dict:
        return self._more

    def _finish(self, q: dict, found: dict) -> tuple[bool, str]:
        """Work it out and write it, only when the machine is as it was."""
        app, be, tool = self.app, self.app.backend, q["tool"]
        self._more = {"what": q["what"], "tool": tool, "way": q["way"]}
        if not found:
            return True, f"T{tool} is up" if q["way"] == "up" else f"T{tool} is over the setter"
        with app._lock:
            st, s, k = be.poll(), self.settings(), self.k()
            why, w = app._motion_safety_reason(st, "set a tool's length"), self._now(st)
            zero, lens, table = w.zero, w.lens, w.z.get(q["h"])
            if why:
                return False, f"{why}. Nothing was changed."
            if q["version"] != int(be.program_version()) or int(st.tool_in_spindle or 0) != tool or zero != q["zero"] or w.tie != q["tie"]:
                return False, "The program, the tool or the zero was changed meanwhile: measure again. Nothing was changed."
            if table is None:
                return False, f"T{q['h']} is not in the tool table any more. Nothing was changed."
            if found.get("missed"):
                return self._gone(st, tool, f"T{tool} is more than {self.show(NEAR)} shorter than before: is it broken?")
            p, last = found["z"], q["last"]
            if last is not None and p - last > NEAR and q["what"] == "length" and not q.get("sure"):
                text = f"T{tool} is {self.show(p - last)} longer than the last time. Is it the right tool, and was it the setter that it touched?"
                self.wait = {"q": q, "found": found, "text": text}
                return False, f"{text} Nothing is set yet."
            if q["to"]:
                self._touched(q, found)
            if q["what"] == "tie":
                lens.tie_to(p * k - table)
                app._save_lengths(st)
                return True, f"The setter is ready: T{tool} touched it, and the other tools can be measured there now"
            if q["what"] == "check":
                off = p - (q["tie"] + table) / k
                self._more["off"] = round(off, 5)
                if abs(off) <= s["limit"]:
                    return True, f"T{tool} is as long as before: {self._than(off)}"
                return self._gone(st, tool, f"T{tool} is {self._than(off)} than before. " + ("Is it broken or worn, or did it slip in its holder?" if off < 0 else "Did it slip in its holder, or is there a chip on the setter?"))
            g92 = float((getattr(getattr(be, "stat", None), "g92_offset", None) or (0.0,) * 3)[2])
            if q["what"] == "zero":
                ok, msg = self._write_zero(st, zero[0], (p - q["at"]) * k - g92 - table)
                if not ok:
                    return False, f"The zero was not set: {msg}"
                lens.spindle(tool)
                lens.zeroed(tool, table, app._z_zero(be.poll()))
                app._save_lengths(st)
                self._more.update(axes="Z", index=zero[0])
                return True, f"Z is set with T{tool}. Take the plate away"
            z = p * k - q["tie"] if q["to"] else (p - q["at"]) * k - zero[1] - g92
            ok, msg = be.set_table_length(q["h"], z)
            if not ok:
                return False, f"The length was not set: {msg}"
            end = time.monotonic() + 2
            while abs((now := app._table_z().get(q["h"], math.inf)) - z) > 1e-4 * k and time.monotonic() < end:       # (the table is a file)
                time.sleep(0.05)
            if abs(now - z) > 1e-4 * k:
                return False, f"The tool table does not hold the length of T{tool}: look at it before you cut"
            lens.spindle(tool)
            lens.measured(tool, now, zero)
            app._save_lengths(st)
            text = f"T{tool} is measured"
            if lens.holders and last is not None and abs(p - last) > s["limit"]:
                text += f": {self._than(p - last)} than the last time" + (". Look whether it is broken" if p < last else "")
                self._more["off"] = round(p - last, 5)
            return True, text if q["to"] else f"{text}. Take the plate away"

    def _than(self, off: float) -> str:
        return f"{self.show(abs(off))} {'longer' if off > 0 else 'shorter'}" if abs(off) >= 5e-5 else "to the last digit"

    def _gone(self, st, tool: int, text: str) -> tuple[bool, str]:
        """What it was measured to be it is no more: it is asked for again before it cuts."""
        self.app._tool_lengths(st).forget(tool)
        self.app._save_lengths(st)
        return False, f"{text} Its length counts no more: look at it, and measure it again."

    def _touched(self, q: dict, found: dict) -> None:
        """It was there: its place, and where this tool touched, for the next time."""
        s = self.settings()
        new = {"last": {**s["last"], str(q["tool"]): round(found["z"], 5)}, "fresh": True}
        if not s["fresh"]:                       # somebody looked, and perhaps jogged it to the middle: its place since the new home
            new.update({a: round(s[a] + found[a] - q["to"][i], 5) for i, a in enumerate("xy")}, last={str(q["tool"]): round(found["z"], 5)})
        self._missed.discard(q["tool"])
        self._note(**new)

    def _write_zero(self, st, index: int, w: float) -> tuple[bool, str]:
        be = self.app.backend
        unit = (25.4 if str(st.program_units or "").lower().startswith("mm") else 1.0) / self.k()        # G10 reads the program's units
        code, wait = f"G10 L2 P{index} Z{w * unit:.6f}", getattr(be, "_setup_mdi", None)
        return wait(code, lambda now: abs(float(now.g5x_offset[2]) - w) < 1e-4 * self.k()) if wait else be.run_mdi(code)
