"""Zero with a touch probe: the control finds the block's top, a side, a corner, its middle, the middle of a hole or of a round boss.

LinuxCNC makes every move and every stop; the moves, the guards and the thread are those of touch_moves.py. Each side is touched twice:
quickly to find it, then slowly from a step back, and the slow one counts. The work offset is written once, at the very end, in one line
(G10 L2): whatever goes wrong before, nothing has changed.

Z and the cutters' lengths (tool_lengths.py): the probe is a tool with a number and a length of its own. A Z zero set with it counts
from its length like that of any other tool, so a cutter's length is only used where it was measured in the same set as the
probe's; every other cutter is asked for. A program that uses no tool lengths can't take its Z from a probe at all, and is told so.

Places are machine coordinates in inches here. Tried on LinuxCNC's own motion with a pretend probe and block (tests/linuxcnc/run-probe-check.sh), never on a real machine.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

import folders
import pretend_block
from touch_moves import AGREE, BACK, FAST, GO, NEAREST, SLOW, Finder, Halt, Moves, Rig, number as _num  # noqa: F401

folders.import_all()
import settings  # noqa: E402

PROBE_FILE = settings.folder("web") / "probe.json"         # {tool, tip, stem}: which tool the probe is, the size of its tip and how long its thin stem is, inches

LOOK = 0.5                             # how far it looks for the top below it, and for a side it stands beside
INSET = 0.5                            # a corner: at most this far inside both sides
CLEAR = 0.25                           # how far beside the block it goes down
LIFT = 0.2                             # above the top on the way across
DOWN = 0.2                             # beside the block: the tip's end below the top
HIGHER, UPRIGHT = 0.03, 0.002          # one side is touched once more so much higher, and must be at the same place within this
KINDS = ("top", "edge", "corner", "middle", "hole", "boss")
SIDES = {"left": ("X", 1), "right": ("X", -1), "front": ("Y", 1), "back": ("Y", -1)}       # the axis, and the way towards the block
_SPINDLE = re.compile(r"(?<![A-Z])M\s*0*1?[34](?!\d)")                       # M3, M4, and M13, M14 of the conversational programs


def turns_spindle(typed: str) -> bool:
    return bool(_SPINDLE.search(re.sub(r"\([^)]*\)|;[^\n]*", "", typed).upper()))


NUMBERS = {"fast": FAST, "slow": SLOW, "go": GO, "back": BACK, "look": LOOK, "inset": INSET, "clear": CLEAR, "lift": LIFT, "down": DOWN, "higher": HIGHER}


class Cycle(Moves):
    """The touches of one find. rig, say, show: touch_moves.Moves; tip: how wide the probe's tip is."""

    def __init__(self, rig, tip: float, *more, **said):
        super().__init__(rig, *more, **said)
        self.tip, self.r = tip, tip / 2

    # ---- finds: each gives {"at": {axis: (place of the surface or the middle)}, "wide": {axis: measured}}
    def top(self, reach: float = LOOK) -> float:
        self.say("Down to the top of the block")
        z = self.rig.pos()[2]
        low = self.rig.limits()["Z"][0]
        reach = min(reach, z - low - 0.02)
        if reach < 0.05:
            raise Halt("Z is at the end of its way down")
        return self.touch("Z", -1, reach, nothing=f"Nothing within {self.show(reach)} below the tip. Bring it nearer to the top")

    def _above(self, start: float, top: float) -> float:
        """The height for the ways across: where it began, or a bit above the top."""
        high = min(max(start, top + LIFT), self.rig.limits()["Z"][1] - 0.01)
        if high < top + 0.05:
            raise Halt("There is no room above the block: Z is at the end of its way up")
        self.go(Z=high)
        return high

    def _beside(self, down: float, height: float | None) -> float:
        down = max(down, self.r + 0.04)          # the ball's middle below the top edge
        if height is not None and down > height + 1e-6:
            raise Halt(f"The block is only {self.show(height)} high: this tip has to go {self.show(down)} down to touch its side. Set X and Y another way")
        return down

    def edge(self, side: str) -> dict:
        axis, sign = SIDES[side]
        i = "XYZ".index(axis)
        start = self.rig.pos()[i]
        self.room(**{axis: tuple(sorted((start, start + sign * LOOK)))})
        self.say(f"To the {side} of the block")
        z = self.rig.pos()[2]
        at = self.touch(axis, sign, LOOK, nothing=f"Nothing within {self.show(LOOK)} towards the block. Is it beside the {side}, and below the top?")
        # where the top is it does not know: a tip that is not deep enough meets the edge with its round underside, too far in
        self.go(Z=min(z + HIGHER, self.rig.limits()["Z"][1] - 0.001))
        hit = self._to({axis: at + sign * BACK}, SLOW)
        self.step_back(axis, sign, None)
        if hit is None or abs(hit[i] - at) > UPRIGHT:
            self.go(**{axis: start})
            raise Halt(f"The tip is not deep enough, it meets the edge of the block. Bring its end at least {self.show(self._beside(0, None) + HIGHER)} below the top of the block")
        self.go(**{axis: start})
        self.go(Z=z)
        return {"at": {axis: at + sign * self.r}, "wide": {}}

    def corner(self, sides, down: float = DOWN, height: float | None = None) -> dict:
        """sides: ("left" | "right", "front" | "back"). It stands above the block, at most INSET inside both sides."""
        down = self._beside(down, height)
        start = self.rig.pos()
        out = INSET + self.r + CLEAR
        ways = [(*SIDES[s], s) for s in sides]
        self.room(**{a: tuple(sorted((start["XYZ".index(a)], start["XYZ".index(a)] - s * out))) for a, s, _ in ways})
        top = self.top()
        high = self._above(start[2], top)
        at = {}
        for axis, sign, side in ways:
            home = start["XYZ".index(axis)]
            self.say(f"To the {side} of the block")
            self.go(**{axis: home - sign * out})
            self.go(f"It came down on something beside the {side}. Put it nearer to the corner, at most {self.show(INSET)} inside both sides, and look for clamps", Z=top - down)
            at[axis] = self.touch(axis, sign, out, nothing=f"The {side} of the block was not found") + sign * self.r
            self.go(Z=high)
            self.go(**{axis: home})
        for axis, sign, side in ways:
            if sign * (start["XYZ".index(axis)] - at[axis]) < 0.02:
                raise Halt(f"It stood too near to the {side} edge to measure rightly. Put it further in")
        return {"at": {**at, "Z": top}, "wide": {}}

    def middle(self, size: dict, down: float = DOWN, height: float | None = None, round_: bool = False) -> dict:
        """size: axis -> how wide the block should be there. It stands above about its middle."""
        down = self._beside(down, height)
        start = self.rig.pos()
        out = {a: w / 2 + self.r + CLEAR for a, w in size.items()}
        self.room(**{a: (start["XYZ".index(a)] - o, start["XYZ".index(a)] + o) for a, o in out.items()})
        what = "boss" if round_ else "block"
        top = self.top()
        high = self._above(start[2], top)
        at, wide = {}, {}
        for axis, w in size.items():
            i = "XYZ".index(axis)
            home, found = start[i], []
            for sign in (1, -1):
                side = next(s for s, v in SIDES.items() if v == (axis, sign))
                self.say(f"To the {side} side")
                self.go(**{axis: home - sign * out[axis]})
                self.go(f"It came down on something at the {side}. Is it above the middle, is the {what} {self.show(w)} wide{f' and more than {self.show(down)} high' if round_ else ''}, and is a clamp there?", Z=top - down)
                found.append(self.touch(axis, sign, 2 * CLEAR + min(w / 4, 0.5), nothing=f"The {side} side was not found where it should be. Is it above the middle, and is the {what} {self.show(w)} wide?") + sign * self.r)
                self.go(Z=high)
            at[axis], wide[axis] = sum(found) / 2, found[1] - found[0]
            self.go(**{axis: at[axis]})
        if round_:
            wide = {"round": wide[list(size)[-1]]}       # the second way goes through the middle, the first may have been beside it
        return {"at": {**at, "Z": top}, "wide": wide}

    def hole(self, dia: float) -> dict:
        """It stands in the hole, below its edge, somewhere about the middle."""
        room = (dia - self.tip) / 2
        if room < 0.02:
            raise Halt(f"A tip of {self.show(self.tip)} has no room in a hole of {self.show(dia)}")
        reach = room + CLEAR
        start = self.rig.pos()
        self.room(X=(start[0] - reach, start[0] + reach), Y=(start[1] - reach, start[1] + reach))
        at, wide = {}, {}
        for axis in "XY":
            i = "XYZ".index(axis)
            home, found = self.rig.pos()[i], []
            for sign, side in ((1, "right" if axis == "X" else "back"), (-1, "left" if axis == "X" else "front")):
                self.say(f"To the {side} of the hole")
                found.append(self.touch(axis, sign, reach, tight=True, nothing=f"No wall within {self.show(reach)}. Is the tip down in the hole, and is the hole {self.show(dia)} wide?") + sign * self.r)
                self.go(**{axis: home})
            at[axis], wide[axis] = sum(found) / 2, found[0] - found[1]
            self.go(**{axis: at[axis]})
        return {"at": at, "wide": {"round": wide["Y"]}}

    def run(self, q: dict) -> dict:
        """q: what checked() gives."""
        if self.rig.touching():
            raise Halt("The probe already says it touches something")
        kind = q["kind"]
        if kind == "top":
            start = self.rig.pos()[2]
            z = self.top()
            self.go(Z=min(max(start, z + LIFT), max(self.rig.limits()["Z"][1] - 0.01, z + BACK)))
            return {"at": {"Z": z}, "wide": {}}
        if kind == "edge":
            return self.edge(q["side"])
        if kind == "corner":
            return self.corner(q["corner"], q["down"], q["height"])
        if kind == "hole":
            return self.hole(q["dia"])
        size = {"X": q["dia"], "Y": q["dia"]} if kind == "boss" else {a: q["size"][a] for a in q["axes"]}
        return self.middle(size, q["down"], q["height"], round_=kind == "boss")


# ---------------------------------------------------------------------- what is asked for, and what it means for the zero
def checked(req: dict) -> tuple[dict | None, str]:
    """(the find, "") or (None, why not). Lengths in inches; block: {min, max} in the program's coordinates."""
    kind = req.get("kind")
    if kind not in KINDS:
        return None, "What is to be found?"
    b = req.get("block") if isinstance(req.get("block"), dict) else None
    if b is not None:
        lo, hi = b.get("min"), b.get("max")
        ok = all(isinstance(v, list) and len(v) == 3 and all(_num(x, -1000, 1000) is not None for x in v) for v in (lo, hi))
        if not ok or not all(hi[i] - lo[i] > 0.01 for i in range(3)):
            return None, "The size of the block is not known"
    q = {"kind": kind, "z": req.get("z") is True or kind == "top", "block": b, "down": _num(req.get("down", DOWN), 0.02, 1.0), "height": b["max"][2] - b["min"][2] if b else None}
    if q["down"] is None:
        return None, "How far down beside the block? 0.02 to 1 inch"
    if kind in ("edge", "corner", "middle") and b is None:
        return None, "The size of this program's block is not known"
    if kind == "edge":
        if req.get("side") not in SIDES:
            return None, "Which side of the block?"
        q["side"], q["z"] = req["side"], False
    if kind == "corner":
        c = req.get("corner")
        if not (isinstance(c, list) and len(c) == 2 and c[0] in ("left", "right") and c[1] in ("front", "back")):
            return None, "Which corner of the block?"
        q["corner"] = tuple(c)
    if kind == "middle":
        if req.get("axes", "XY") not in ("X", "Y", "XY"):
            return None, "Between which sides?"
        q["axes"] = req.get("axes", "XY")
        q["size"] = {a: b["max"][i] - b["min"][i] for i, a in enumerate("XY")}
    if kind in ("hole", "boss"):
        q["dia"] = _num(req.get("dia"), 0.03, 40)
        if q["dia"] is None:
            return None, f"How wide is the {kind}?"
        at = req.get("at", [0, 0])
        if not (isinstance(at, list) and len(at) == 2 and all(_num(v, -1000, 1000) is not None for v in at)):
            return None, f"Where is the middle of the {kind} in the program?"
        q["at"] = [float(v) for v in at]
        if kind == "hole":
            q["z"] = False
        else:
            q["height"] = None             # how high it stands above the rest is not known
    return q, ""


def places(q: dict, found: dict) -> dict:
    """axis -> (the place on the machine, what it is in the program)."""
    at, b, out = found["at"], q["block"], {}
    for axis in "XY":
        if axis not in at:
            continue
        i = "XY".index(axis)
        if q["kind"] in ("hole", "boss"):
            want = q["at"][i]
        elif q["kind"] == "middle":
            want = (b["min"][i] + b["max"][i]) / 2
        else:
            side = q["side"] if q["kind"] == "edge" else q["corner"][i]
            want = b["min"][i] if side in ("left", "front") else b["max"][i]
        out[axis] = (at[axis], want)
    if q["z"] and "Z" in at:
        out["Z"] = (at["Z"], b["max"][2] if b else 0.0)
    return out


def sizes(q: dict, found: dict) -> list[dict]:
    """What was measured against what the program expects: [{name, is, want, off}]. off: so far apart that it may be another piece."""
    out = []
    for axis, wide in found["wide"].items():
        if axis == "round":
            want, name, much = q["dia"], "The hole" if q["kind"] == "hole" else "The boss", 0.04
        else:
            want, name, much = q["size"][axis], "Left to right" if axis == "X" else "Front to back", 0.1
        out.append({"name": name, "is": wide, "want": want, "off": abs(wide - want) > much})
    return out


# ---------------------------------------------------------------------- in the console
class TouchProbe(Finder):
    """Its buttons: {"action": "probe", "do": settings | in | start | stop | take | drop}. seen: since the probe was put in."""

    def __init__(self, app):
        super().__init__(app)
        self._set: dict | None = None
        self._placed = True                # (perhaps one is left from a service before this one)
        self._last = ("", 0)               # what the last find set: (axes, work offset)
        self._z_set: tuple | None = None   # the Z zero that was set with the probe: (work offset, its Z)

    # ---- what is known of the probe
    def settings(self) -> dict:
        if self._set is None:
            raw = self.read(PROBE_FILE)
            tool, tip = raw.get("tool"), _num(raw.get("tip"), 0.02, 1.0)
            self._set = {"tool": tool, "tip": tip} if isinstance(tool, int) and 0 < tool < 1000 and tip else {"tool": 0, "tip": 0.0}
            self._set["stem"] = _num(raw.get("stem"), 0.1, 8) or 0.0
        return self._set

    def keep(self, **said) -> tuple[bool, str]:
        """What part_probe.py asked for or found out: stem, and the tip's true width. It is the same tip, as long as before"""
        self._set = {**self.settings(), **said}
        try:
            self.write(PROBE_FILE, {k: v for k, v in self._set.items() if v or k != "stem"})
        except OSError as e:
            return False, f"Not kept: {e}"
        return True, "Kept"

    def _no_z(self) -> str:
        """Why Z can't come from the probe for this program; "" when it can."""
        stops = self._stops()
        if not stops:
            return "This program does not say which tool cuts: set Z with the cutter itself."
        if any(not s["h"] for s in stops):
            return "This program uses no tool lengths: set Z with the cutter itself."
        return ""

    def _z_words(self, st) -> tuple[bool, str]:
        """(no cutter is still to be measured after Z was set with the probe, which ones are, in words)."""
        k, z = self.app._tool_lengths(st), {0: 0.0, **self.app._table_z()}
        tool = self.settings()["tool"]
        known = k._has(tool, z.get(tool))
        ask = [s["tool"] for s in self._stops() if not (known and k._has(s["tool"], z.get(s["h"])) and k.tools[s["tool"]]["set"] == k.tools[tool]["set"])]
        ask = list(dict.fromkeys(ask))
        if not ask:
            return True, "The cutters' lengths are known against the probe."
        some = ", ".join(f"T{t}" for t in ask[:4]) + (" and others" if len(ask) > 4 else "")
        return False, f"{some}: length not known against the probe. You will be asked to touch it off." if len(ask) == 1 else f"{some}: lengths not known against the probe. You will be asked to touch each off."

    def state(self, st) -> dict:
        real = self.app._is_real(st)
        now = self.settings()
        inside = real and now["tool"] > 0 and int(st.tool_in_spindle or 0) == now["tool"]
        out = {"can": real, "pretend": real and self._pretend(), "tool": now["tool"], "tip": now["tip"], "in": inside, "on": bool(getattr(st, "probe_on", False)), "tested": self.seen,
               "busy": self.busy, "text": self.text, "done": self.done, "ask": self.wait["text"] if self.wait else "", "how": NUMBERS}
        out["z_set"] = bool(real and self._z_set and self._z_set[0] == (z := self.app._z_zero(st))[0] and abs(self._z_set[1] - z[1]) < 1e-4)       # Z zero is still the probe's
        if inside and not self.busy:
            no = self._no_z()
            good, text = (False, no) if no else self._z_words(st)
            out.update(no_z=no, z=text, z_good=good)
        return out

    def tick(self, st) -> None:
        """Every pass of the console: was the tip touched with a finger since the probe was put in?"""
        if self.busy:
            return
        if self._placed and self._pretend() and int(st.tool_in_spindle or 0) != self.settings()["tool"]:
            self._placed = False
            pretend_block.away()             # it would stop the program that cuts there
        may = self.settings()["tool"] > 0 and int(st.tool_in_spindle or 0) == self.settings()["tool"] and st.machine_on
        if not may:
            self.seen = False
        self._finger(st, may)
        if self.wait and (not st.all_homed or not st.machine_on):
            self.wait = None

    def rehomed(self) -> None:
        """HOME gives the machine's places new numbers: what was measured before means nothing any more."""
        self.wait = self._z_set = None

    def hinders(self, st, spindle: bool = False, typed: str | None = None, rest: bool | int = False) -> str:
        """Why the spindle, or this program, or a line that was typed in, is not to be started: the probe is in, and its cable would be wound up."""
        tool = self.settings()["tool"]
        if not tool or int(st.tool_in_spindle or 0) != tool or not self.app._is_real(st) or st.paused or st.tool_change:
            return ""
        if typed is not None:
            spindle = turns_spindle(typed)
            if not spindle:
                return ""
        if spindle:
            return f"T{tool}, the probe, is in the spindle: put a cutter in first"
        if rest and rest is not True and self._at_turn(int(rest)):
            return ""           # (after a turn it only goes up, and then waits for the cutter to take the probe's place)
        if rest:                # a start at a later tool (tool_lengths.rest_of) goes down to the piece before its tool change, with that tool's length
            return f"T{tool}, the probe, is in the spindle: put the cutter in that it begins with, and touch it off"
        info, stops = self.app.backend.program_info(), self._stops()
        code, first = str(info.get("gcode") or "").splitlines(), stops[0]["line"] if stops else 10**9
        before = re.sub(r"\([^)]*\)|;[^\n]*", "", "\n".join(code[:first - 1])).upper()
        if _SPINDLE.search(before) or any(int(s.line) < first for s in info.get("segments") or []):
            return f"T{tool}, the probe, is in the spindle, and this program begins without a tool change: put the cutter in first"
        return ""

    def _at_turn(self, line: int) -> bool:
        turns = getattr(self.app, "turns", None)
        return bool(turns and turns.at_turn(line))

    # ---- the buttons
    def action(self, st, req: dict) -> tuple[bool, str]:
        act = req.get("do")
        if act == "stop":
            self.stop()
            return True, "Stopped"
        if self.busy or getattr(self.app.backend, "probing", False):
            return False, self.BUSY
        if act == "settings":
            return self._settings(req)
        if act == "drop":
            self.wait = None
            return True, "Nothing was changed"
        if not self.app._is_real(st):
            return False, "This needs a machine with a touch probe"
        why = self.app._motion_safety_reason(st, "use the probe") or self._spins(st)
        if why:
            return False, why
        if act == "in":
            return self._put_in()
        if act == "take":
            w, self.wait = self.wait, None
            if not w:
                return False, "There is nothing to set"
            ok, text = self._zero(w["q"], w["found"])
            self._end(ok, text)
            return ok, text
        if act == "start":
            return self._start(st, req)
        if act in ("finger", "block") and self._pretend():
            if act == "finger":
                pretend_block.finger()
                return True, ""
            q, why = checked(req)
            if q is None:
                return False, why
            k = 25.4 if getattr(self.app.backend, "ini_is_metric", False) else 1.0
            self._placed = True
            pretend_block.put(q, self.settings()["tip"], [v / k for v in st.pos_mach], k)
            return True, "A pretend block lies there now"
        return False, "What is the probe to do?"

    def _settings(self, req: dict) -> tuple[bool, str]:
        tool, tip = req.get("tool"), _num(req.get("tip"), 0.02, 1.0)
        if isinstance(tool, bool) or not isinstance(tool, int) or not 0 < tool < 1000:
            return False, "The probe's tool number: 1 to 999"
        if tip is None:
            return False, "How wide is the probe's tip? 0.02 to 1 in (0.5 to 25 mm)"
        if any(s["tool"] == tool for s in self._stops()):
            return False, f"T{tool} is a cutter of this program: give the probe a number of its own"
        if tool not in self.app._table_z():
            metric = str(self.app.tools_dict().get("units")) == "mm"
            r = self.app.tools_action({"action": "add", "tool": tool, "pocket": tool, "diameter": round(tip * (25.4 if metric else 1), 5), "z_offset": 0, "comment": "touch probe"})
            if not r["ok"]:
                return False, r["message"]
        elif not re.search(r"\bprobe\b", next((str(t.get("comment") or "") for t in self.app.tools_dict()["tools"] if t["tool"] == tool), ""), re.I) and req.get("sure") is not True:
            return False, f"T{tool} is something else in the tool table. Take a free number"
        self._set = {"tool": tool, "tip": tip, "stem": self.settings()["stem"] if tip == self.settings()["tip"] else 0.0}
        self.seen = self._was_on = False
        self.wait = None
        self._new_length(tool, tip)
        try:
            self.write(PROBE_FILE, {k: v for k, v in self._set.items() if v or k != "stem"})
        except OSError as e:
            return False, f"Not kept: {e}"
        return True, f"T{tool} is the probe"

    def _new_length(self, tool: int, tip: float) -> None:
        """Another tip is seldom as long as the last one: no cutter's length is known against the probe any more."""
        st = self.app.backend.poll()
        k = self.app._tool_lengths(st)
        if tool in k.tools:
            k.forget(tool)
            self.app._save_lengths(st)
        table = self.app.tools_dict()
        d = round(tip * (25.4 if str(table.get("units")) == "mm" else 1), 5)
        row = next((t for t in table["tools"] if t["tool"] == tool), None)
        if row and abs(float(row.get("diameter") or 0) - d) > 5e-5:
            self.app.tools_action({**row, "action": "update", "orig_tool": tool, "diameter": d})

    def _put_in(self) -> tuple[bool, str]:
        tool = self.settings()["tool"]
        if not tool:
            return False, "Which tool number is the probe?"
        if tool not in self.app._table_z():
            return False, f"T{tool} is not in the tool table"
        self.seen = self._was_on = False
        ok, msg = self.app.backend.tool_in(tool, 0 if self._no_z() else tool)
        return bool(ok), f"T{tool}, the probe, is in" if ok else str(msg)

    def _start(self, st, req: dict) -> tuple[bool, str]:
        self.stopped.clear()                 # (a stop from here on counts)
        app, be, now = self.app, self.app.backend, self.settings()
        q, why = checked(req)
        if q is None:
            return False, why
        if req.get("version") is not None and int(req["version"]) != int(be.program_version()):
            return False, "The program has changed: look at it again"
        if not now["tool"] or int(st.tool_in_spindle or 0) != now["tool"]:
            return False, "The probe is not in the spindle"
        if any(s["tool"] == now["tool"] for s in self._stops()):
            return False, f"T{now['tool']} is a cutter of this program"
        index = req.get("index")
        if index is not None and (isinstance(index, bool) or not isinstance(index, int) or not 1 <= index <= 9):
            return False, "Which work offset?"
        q["index"] = index or int(st.g5x_index or 1)
        own = next((s["wcs"] for s in self._stops()), 0)
        if index is None and own not in (0, q["index"]):
            return False, f"This program is in {app._WCS_NAMES[own - 1]}, the machine is in {app._WCS_NAMES[q['index'] - 1]}: go to it first"
        if q["z"]:
            why = self._no_z()
            if why:
                return False, why
            # the zero of another vise gets the lengths of the first: so the probe must be one of them
            tool, z = now["tool"], app._table_z()
            if q["index"] != int(st.g5x_index or 1) and not app._tool_lengths(st).known(tool, z.get(tool), app._z_zero(st)):
                return False, "Z of the first vise was set with another tool, or the probe was out since: set Z of all vises with the same tool, one after the other"
        why = self._unwired(st, "Touch the tip with a finger")
        if why:
            return False, why
        q["version"], tip = int(be.program_version()), now["tip"]
        return self._begin(st, lambda rig: Cycle(rig, tip, self._say, self.show).run(q), lambda found: self._finish(q, found), req.get("mm"))

    def more(self) -> dict:
        return {"axes": self._last[0], "index": self._last[1]}        # what was set, and in which work offset

    def _finish(self, q: dict, found: dict) -> tuple[bool, str]:
        off = [g for g in sizes(q, found) if g["off"]]
        if not off:
            return self._zero(q, found)
        text = " ".join(f"{g['name']} {'' if g['name'].startswith('The') else 'it '}measures {self.show(g['is'])}, {self.show(g['want'])} was planned." for g in off)
        self.wait = {"q": q, "found": found, "text": text}
        return False, f"{text} Nothing is set yet."

    def _zero(self, q: dict, found: dict) -> tuple[bool, str]:
        """Write the zero: all its axes in one line, and only when the machine is as it was."""
        app, be = self.app, self.app.backend
        with app._lock:
            st = be.poll()
            why = app._motion_safety_reason(st, "set the zero")
            if why:
                return False, f"{why}. Nothing was changed."
            tool = int(st.tool_in_spindle or 0)
            if q["version"] != int(be.program_version()):
                return False, "The program was changed meanwhile: probe again. Nothing was changed."
            if tool != self.settings()["tool"]:
                return False, "The probe is not in the spindle any more. Nothing was changed."
            z = app._table_z().get(tool)
            if q["z"] and z is None:
                return False, f"T{tool} is not in the tool table any more. Nothing was changed."
            k = 25.4 if getattr(be, "ini_is_metric", False) else 1.0
            prog_mm = str(st.program_units or "").lower().startswith("mm")
            unit = (25.4 if prog_mm else 1.0) / k                          # G10 reads the program's units
            g92 = getattr(getattr(be, "stat", None), "g92_offset", None) or (0.0,) * 3
            tool_xy = (float(st.tool_offset[0]), float(st.tool_offset[1]))
            want, words = {}, []
            for axis, (at, is_) in places(q, found).items():
                i = "XYZ".index(axis)
                # at that place the control is to read is_: with the tip of the probe there, so its own length is taken off in Z
                want[axis] = (at - is_) * k - float(g92[i]) - (z if axis == "Z" else tool_xy[i])
                words.append(f"{axis}{want[axis] * unit:.6f}")
            here = q["index"] == int(st.g5x_index or 1)
            code = f"G10 L2 P{q['index']} {' '.join(words)}"
            wait = getattr(be, "_setup_mdi", None)
            there = lambda s: not here or all(abs(float(s.g5x_offset["XYZ".index(a)]) - v) < 1e-4 * k for a, v in want.items())  # noqa: E731
            ok, msg = wait(code, there) if wait else be.run_mdi(code)
            if not ok:
                return False, f"The zero was not set: {msg}"
            if "Z" in want and here:
                lens = app._tool_lengths(st)
                lens.spindle(tool)
                self._z_set = app._z_zero(be.poll())
                lens.zeroed(tool, z, self._z_set)
                app._save_lengths(st)
        axes = list(want)
        text = (f"{', '.join(axes[:-1])} and {axes[-1]} are set." if len(axes) > 1 else f"{axes[0]} is set.")
        text = " ".join([text, *(f"{g['name']}: {self.show(g['is'])}, {self.show(g['want'])} planned." for g in sizes(q, found))])
        self._last = ("".join(axes), q["index"])
        return True, text
