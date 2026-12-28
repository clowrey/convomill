"""Measuring a piece that is clamped, with the touch probe: the sizes of the finished part after its run ("part"), and where a piece sits after it was
clamped anew ("piece"). What is touched, and on which ways, is worked out by the page (planner/touch-probe/part_measures.js, planner/touch-probe/find_piece.js) from the piece as it is
cut; here every number of it is looked at once more, the moves are made (touch_moves.py), and the touches are turned into sizes.

HOW IT GOES. The tip stands over the piece's top, brought there by hand or, when asked for ("there"), up at the top of Z's travel and across. It goes down on
the top: from this touch on the probe's own length does not matter, all other heights count from it. Then for each touch: up over everything that is known,
across, down beside or into what is measured, to within a short way of the wall, a quick touch, a slow one that counts, and back. EVERY move is one that
LinuxCNC ends where something is touched (G38.3), but for the short step back from a touch. Whatever is touched where nothing should be, and whatever is not
touched where something should be, ends all of it: a probe whose wire is off would otherwise be driven on blindly.

THE ARITHMETIC. The tip is d wide. A wall that it touches going to sign s with its middle at m is at m + s d/2. Between two walls: b - a. In a bore the first
two touches, left and right, are a chord e beside the middle, e being what front and back then show; with R the way of the tip's middle and t half the chord,
R = sqrt(t^2 + e^2), and the bore is 2R + d wide, a boss 2R - d.
The tip's true width: a ring or a block whose size W is known measures W - w too wide or too narrow with a tip taken for d: d is put right by that ("tip").

X and Y of the program come from the work offset in force; nothing is written but, for a piece, that offset by what was measured, when somebody says so.
Never run on a real machine."""
from __future__ import annotations

import math
import re

from touch_moves import GO, NEAREST, FAST, SLOW, Finder, Halt, Moves, number
from touch_probe import Cycle as Find

OVER = 60.0             # inches a minute, up and across at the top of Z's travel
DOWN = 0.5              # the tip may stand so high over the top when it goes down on it
NUMBERS = {"over": OVER, "go": GO, "fast": FAST, "slow": SLOW, "down": DOWN}
KINDS = {"round": 4, "width": 2, "depth": 1, "side": 1}         # how many touches each is made of
MOST = 60               # sizes in one go
TIP = 0.02              # a tip that is further than this from what was said is another one


def checked(req: dict) -> tuple[dict | None, str]:
    """(what is to be touched, "") or (None, why not). Inches, in the program's coordinates."""
    first, items = req.get("first"), req.get("items")
    f = {k: number(first.get(k), -1000, 1000) for k in ("x", "y", "z")} if isinstance(first, dict) else {}
    near, high = number(first.get("near"), 0.01, 1) if f else None, number(req.get("high"), -1000, 1000)
    if not f or None in f.values() or near is None or high is None or not f["z"] + 0.05 <= high <= f["z"] + 12:
        return None, "Where is the top of the piece?"
    if not isinstance(items, list) or not 0 < len(items) <= MOST:
        return None, "What is to be measured?" if not items else f"Not more than {MOST} at once"
    out = []
    for it in items:
        kind, touches = (it.get("kind"), it.get("touches")) if isinstance(it, dict) else (None, None)
        if KINDS.get(kind) is None or not isinstance(touches, list) or len(touches) != KINDS[kind] or not re.fullmatch(r"[\w.]{1,20}", str(it.get("id"))):
            return None, "What is to be measured?"
        list_ = []
        for t in touches:
            t = t if isinstance(t, dict) else {}
            v = {k: number(t.get(k), -1000, 1000) for k in ("x", "y", "z", "to")}
            v.update(gap=number(t.get("gap"), 0.015, 0.5), allow=number(t.get("allow"), 0.01, 0.35), axis=t.get("axis"), sign=t.get("sign"))
            if None in v.values() or v["axis"] not in ("X", "Y", "Z") or v["sign"] not in (1, -1) or (v["axis"] == "Z") != (kind == "depth") or v["z"] > high:
                return None, "One of the touches is not right"
            way = v["to"] - (v["z"] if kind == "depth" else v["x" if v["axis"] == "X" else "y"])
            if way * v["sign"] <= 0 or (kind == "depth" and v["sign"] != -1):
                return None, "One of the touches goes the wrong way"
            list_.append(v)
        axes = [(t["axis"], t["sign"]) for t in list_]
        if (kind == "round" and [a for a, _s in axes] != ["X", "X", "Y", "Y"]) or (kind in ("round", "width") and any(axes[i][0] != axes[i + 1][0] or axes[i][1] == axes[i + 1][1] for i in range(0, len(axes), 2))):
            return None, "One of the touches is not right"
        out.append({"id": str(it["id"]), "kind": kind, "name": re.sub(r"[^\w ,.-]", "", str(it.get("name") or "it"))[:40], "touches": list_})
    return {"first": {**f, "near": near}, "high": high, "items": out}, ""


class Inspect(Moves):
    """off: program coordinates + off = places on the machine, for X and Y; done(row): each size as it is known"""

    def __init__(self, rig, tip: float, off, *more, done=lambda row: None, **said):
        super().__init__(rig, *more, **said)
        self.r, self.off, self.done = tip / 2, (*off, 0.0), done

    def top(self, first: dict, high: float) -> float:
        """The first touch: where the piece's top is on the machine. From then on all three axes are known."""
        x, y, z = self.rig.pos()
        if math.dist((x - self.off[0], y - self.off[1]), (first["x"], first["y"])) > first["near"] + 0.02:
            raise Halt("The tip does not stand over the place that was said")
        self.say("Down to the top")
        reach = min(DOWN, z - self.rig.limits()["Z"][0] - 0.02)
        if reach < 0.05:
            raise Halt("Z is at the end of its way down")
        at = self.touch("Z", -1, reach, nothing=f"Nothing within {self.show(reach)} below the tip. Bring it nearer to the top")
        self.off = (self.off[0], self.off[1], at - first["z"])
        self.high = high + self.off[2]
        if self.high > self.rig.limits()["Z"][1] - 0.01:
            raise Halt(f"There is no room above the piece: Z would have to go {self.show(self.high - self.rig.limits()['Z'][1] + 0.01)} higher")
        self.up()
        return at

    def up(self) -> None:
        if self.rig.pos()[2] < self.high - NEAREST:
            self.go(Z=self.high)

    def go_to(self, x: float, y: float, z: float) -> None:
        """over the piece to a place, and down there; not when it stands there already"""
        now, to = self.rig.pos(), (x + self.off[0], y + self.off[1], z + self.off[2])
        if math.dist(now, to) < 1e-3:
            return
        if math.dist(now[:2], to[:2]) > 1e-3:
            self.up()
            self.go(X=to[0])
            self.go(Y=to[1])
        self.go("It came down on something that should not be there", Z=to[2])

    def one(self, t: dict, name: str, dx: float = 0.0, dy: float = 0.0) -> float:
        """One touch: where the surface is, in the program."""
        self.go_to(t["x"] + dx, t["y"] + dy, t["z"])
        i, s = "XYZ".index(t["axis"]), t["sign"]
        at, r = self.rig.pos()[i], 0.0 if i == 2 else self.r
        to = t["to"] + self.off[i] - s * r                              # so far the tip's middle goes when all is right
        nothing = f"{name}: nothing was touched as far as {self.show(t['allow'])} behind its place. Is the zero right, and the probe's wire on?"
        near = to - s * t["gap"]
        if s * (near - at) > NEAREST:
            self.go(f"{name}: it touched something before it was there", **{t["axis"]: near})
        reach = s * (to - self.rig.pos()[i]) + t["allow"]
        hit = self.touch(t["axis"], s, reach, tight=True, nothing=nothing)
        self.go(**{t["axis"]: at})
        return hit + s * r - self.off[i]

    def size(self, it: dict, top: float) -> dict:
        t, kind, name = it["touches"], it["kind"], it["name"].capitalize()
        self.say(f"{name}, {'X' if t[0]['axis'] == 'X' else 'Y' if t[0]['axis'] == 'Y' else 'down'}")
        if kind == "depth":
            return {"got": top - self.one(t[0], name), "at": [t[0]["x"], t[0]["y"]]}
        if kind == "side":
            return {"got": self.one(t[0], name), "at": None}
        a, b = self.one(t[0], name), self.one(t[1], name)
        # (within: going apart the tip touches from between them)
        within = t[0]["sign"] * (t[0]["to"] - t[1]["to"]) > 0
        wide, mid = abs(a - b), (a + b) / 2
        if kind == "width":
            return {"got": wide, "at": [mid, None] if t[0]["axis"] == "X" else [None, mid]}
        dx = mid - (t[0]["to"] + t[1]["to"]) / 2
        self.say(f"{name}, Y")
        c, d = self.one(t[2], name, dx=dx), self.one(t[3], name, dx=dx)
        y, d_y = (c + d) / 2, abs(c - d)
        beside, tip = y - (t[0]["y"] + t[1]["y"]) / 2, (-2 if within else 2) * self.r
        d_x = 2 * math.hypot((wide + tip) / 2, beside) - tip
        return {"got": (d_x + d_y) / 2, "at": [mid, y], "round": abs(d_x - d_y)}

    def all(self, q: dict) -> list[dict]:
        rows = [{"id": "top", "z": self.top(q["first"], q["high"])}]
        for it in q["items"]:
            rows.append({"id": it["id"], **{k: [None if x is None else round(x, 6) for x in v] if isinstance(v, list) else v if v is None else round(v, 6) for k, v in self.size(it, q["first"]["z"]).items()}})
            self.done(rows[-1])
        self.say("Back up")
        self.up()
        return rows


class PartProbe(Finder):
    """Its buttons: {"action": "inspect", "do": stem | there | start | tip | take | note | drop | stop}. The probe itself, its number, its tip and the finger test
    are those of the zero (touch_probe.TouchProbe, app.probe)."""
    NAME = "inspect"
    BUSY = "The probe is measuring"
    UNSET = "The zero was not changed"

    def __init__(self, app):
        super().__init__(app)
        self.what = ""                     # what was measured last: part, piece, there, tip
        self.rows: list[dict] = []         # and what came of it, as far as it got
        self.of = 0                        # the program's version then
        self._found: dict | None = None    # a piece that was found: {index, zero, tool, off}

    @property
    def seen(self) -> bool:                # the finger test is made once for the probe, not for each of its uses
        return bool(getattr(self.app.probe, "seen", False))

    @seen.setter
    def seen(self, _v) -> None:
        pass

    def hinders(self, st, **_what) -> str:
        return ""                          # (the probe in the spindle: TouchProbe says it)

    def tick(self, st) -> None:
        if self.rows and st.task_mode == "AUTO" and not self.busy and not self.app._machine_idle(st):
            self.rows = []                 # the next piece is being cut
        if self._found and (not st.all_homed or not st.machine_on or int(st.tool_in_spindle or 0) != self.app.probe.settings()["tool"]):
            self._found = None

    def rehomed(self) -> None:
        self.wait = self._found = None

    def _z_known(self, st) -> bool:
        """The probe's length belongs to the present Z zero: then the top can be too high or too low"""
        tool = self.app.probe.settings()["tool"]
        return self.app._tool_lengths(st).known(tool, self.app._table_z().get(tool), self.app._z_zero(st))

    def state(self, st) -> dict:
        real, now = self.app._is_real(st), self.app.probe.settings()
        inside = real and now["tool"] > 0 and int(st.tool_in_spindle or 0) == now["tool"]
        return {"can": real, "in": inside, "stem": now.get("stem", 0.0), "busy": self.busy, "text": self.text, "done": self.done, "what": self.what, "of": self.of, "rows": self.rows, "how": NUMBERS,
                "z": bool(inside and not self.busy and self._z_known(st)), "take": self._found is not None}

    # ---- the buttons
    def action(self, st, req: dict) -> tuple[bool, str]:
        act = req.get("do")
        if act == "stop":
            self.stop()
            return True, "Stopped"
        if self.busy or getattr(self.app.backend, "probing", False):
            return False, self.BUSY
        if not self.app._is_real(st):
            return False, "This needs a machine with a touch probe"
        if act == "stem":
            stem = number(req.get("stem"), 0.1, 8)
            if stem is None:
                return False, "How long is its thin stem? 0.1 to 8 in (3 to 200 mm)"
            return self.app.probe.keep(stem=stem)
        if act == "drop":
            self.rows, self._found, self.what = [], None, ""
            return True, "Nothing was changed"
        if act == "note":
            return self._note(req)
        why = self.app._motion_safety_reason(st, "use the probe") or self._spins(st)
        if why:
            return False, why
        if act in ("part", "pretend") and self._pretend():
            return self._play(st, req)
        if act == "take":
            return self._take(st, req)
        if act in ("start", "there", "tip"):
            return self._start(st, req, act)
        return False, "What is the probe to do?"

    def _own_zeros(self, line) -> list[int]:
        turns = getattr(self.app, "turns", None)
        return turns.offsets(line) if turns else []

    def _off(self, st) -> tuple[float, float]:
        """program + this = machine, X and Y, inches"""
        g92 = getattr(getattr(self.app.backend, "stat", None), "g92_offset", None) or (0.0,) * 3
        return tuple((float(st.g5x_offset[i]) + float(g92[i]) + float(st.tool_offset[i])) / self.k() for i in range(2))

    def _start(self, st, req: dict, act: str) -> tuple[bool, str]:
        self.stopped.clear()                 # (a stop from here on counts)
        app, be, now = self.app, self.app.backend, self.app.probe.settings()
        if not now["tool"] or int(st.tool_in_spindle or 0) != now["tool"]:
            return False, "The probe is not in the spindle"
        if req.get("version") is not None and int(req["version"]) != int(be.program_version()):
            return False, "The program has changed: look at it again"
        if act == "tip":
            return self._tip(st, req, now)
        q, why = checked(req)
        if q is None:
            return False, why
        # (a run that was ended at a turn goes on in the work offset of that holding: turned_zero.py)
        at = (app._from or {}).get("line")
        own = next((s["wcs"] for s in self._stops() if not at or s["line"] == at), 0)
        # (several vises, each with a zero of its own: a piece is looked for in one after the other)
        if own and own != int(st.g5x_index or 1) and not (req.get("what") == "piece" and int(st.g5x_index or 1) in self._own_zeros(at)):
            return False, f"This program is in {app._WCS_NAMES[own - 1]}, the machine is in {app._WCS_NAMES[int(st.g5x_index or 1) - 1]}: go to it first"
        why = self._unwired(st, "Touch the tip with a finger")
        if why:
            return False, why
        off, first = self._off(st), q["first"]
        z = float(st.pos_mach[2]) / self.k()
        k = self.k()
        q.update(what="there" if act == "there" else "piece" if req.get("what") == "piece" else "part", version=int(be.program_version()), index=int(st.g5x_index or 1), zero=[float(v) for v in st.g5x_offset[:3]], tool=now["tool"],
                 z_top=(float(st.g5x_offset[2]) + float(st.g92_offset[2]) + float(st.tool_offset[2])) / k + first["z"] if act == "start" and req.get("what") == "piece" and self._z_known(st) else None)
        if act == "there":
            q["to"] = (first["x"] + off[0], first["y"] + off[1])
        elif math.dist((float(st.pos_mach[0]) / k - off[0], float(st.pos_mach[1]) / k - off[1]), (first["x"], first["y"])) > first["near"] + 0.02:
            return False, "Bring the tip over the place that is said here first"
        self.what, self.of, self.rows, self._found = q["what"], q["version"], [], None
        return self._begin(st, lambda rig: self._moves(rig, q, now["tip"], off, z), lambda found: self._finish(q, found), req.get("mm"))

    def _moves(self, rig, q: dict, tip: float, off, z: float) -> dict:
        if q["what"] == "there":
            c = Moves(rig, self._say, self.show)
            top, (x, y) = rig.limits()["Z"][1] - 0.01, q["to"]
            c.room(X=(x, x), Y=(y, y))
            self._say("Up, to the top of its travel")
            if top - z > NEAREST:
                c.go(Z=top, feed=OVER)
            self._say("Across")
            c.go(X=x, feed=OVER)
            c.go(Y=y, feed=OVER)
            return {"there": True}
        c = Inspect(rig, tip, off, self._say, self.show, done=lambda row: self.rows.append(row))
        ways = [(t["x"] + off[0], t["y"] + off[1]) for it in q["items"] for t in it["touches"]]
        c.room(X=(min(w[0] for w in ways), max(w[0] for w in ways)), Y=(min(w[1] for w in ways), max(w[1] for w in ways)))
        return {"rows": c.all(q)}

    def _finish(self, q: dict, found: dict) -> tuple[bool, str]:
        app, be = self.app, self.app.backend
        if found.get("there"):
            return True, "The tip is over the place. Bring it down to the top"
        with app._lock:
            st = be.poll()
            if q["version"] != int(be.program_version()) or int(st.g5x_index or 1) != q["index"] or any(abs(float(a) - b) > 1e-5 for a, b in zip(st.g5x_offset[:3], q["zero"])):
                return False, "The program or the zero was changed meanwhile: measure again."
            n = len(q["items"])
            if q["what"] == "part":
                return True, f"{n} size{'s' if n > 1 else ''} measured"
            top = found["rows"][0]
            if q["z_top"] is not None:
                self.rows.append({"id": "top", "got": round(top["z"] - q["z_top"], 6), "at": None})
            self._found = {"index": q["index"], "zero": q["zero"], "tool": q["tool"], "z": q["z_top"] is not None}
            return True, "The piece is found"

    def _take(self, st, req: dict) -> tuple[bool, str]:
        """The work offset moves by what was measured: {axes: {X: inches, ...}}, which the page worked out from the rows"""
        app, be, f, axes = self.app, self.app.backend, self._found, req.get("axes")
        if not f:
            return False, "There is nothing to take: find the piece first"
        off = {a: number(v, -1, 1) for a, v in axes.items()} if isinstance(axes, dict) else {}
        if not off or None in off.values() or not set(off) <= set("XYZ") or ("Z" in off and not f["z"]):
            return False, "What is to be taken?"
        if int(st.g5x_index or 1) != f["index"] or any(abs(float(a) - b) > 1e-5 for a, b in zip(st.g5x_offset[:3], f["zero"])):
            self._found = None
            return False, "The zero was changed since: find the piece again"
        k = self.k()
        unit = (25.4 if str(st.program_units or "").lower().startswith("mm") else 1.0) / k
        want = {a: f["zero"]["XYZ".index(a)] + v * k for a, v in sorted(off.items())}
        code = f"G10 L2 P{f['index']} {' '.join(f'{a}{v * unit:.6f}' for a, v in want.items())}"
        wait = getattr(be, "_setup_mdi", None)
        there = lambda s: all(abs(float(s.g5x_offset["XYZ".index(a)]) - v) < 1e-4 * k for a, v in want.items())  # noqa: E731
        lens, tool = app._tool_lengths(st), f["tool"]
        ok, msg = wait(code, there) if wait else be.run_mdi(code)
        if not ok:
            return False, f"The zero was not changed: {msg}"
        if "Z" in want:                      # the same set of lengths, counted from another height
            lens.zeroed(tool, app._table_z().get(tool), app._z_zero(be.poll()))
            app._save_lengths(st)
        self._found = None
        text = f"The zero is moved by what was measured: {', '.join(f'{a} {self.show(v)}' for a, v in sorted(off.items()))}"
        with app.core._lock:
            app.core._log(text)
            app.core._bump()
        app.core.notify_change()
        return True, text

    # ---- the tip's true width
    def _tip(self, st, req: dict, now: dict) -> tuple[bool, str]:
        """{in: 'hole' | 'block', size: known}: the tip stands in the hole, or above the middle of the block or ring, whose sides left and right are touched"""
        size, hole = number(req.get("size"), 0.05, 12), req.get("in") == "hole"
        if size is None:
            return False, "How wide is it? 0.05 to 12 in"
        if hole and size < now["tip"] + 0.04:
            return False, "The tip has no room in that hole"
        why = self._unwired(st, "Touch the tip with a finger")
        if why:
            return False, why
        q, tip = {"size": size, "hole": hole, "said": now["tip"], "tool": now["tool"]}, now["tip"]
        self.what, self.rows, self._found = "tip", [], None

        def moves(rig):
            c = Find(rig, tip, self._say, self.show)
            return c.hole(size) if hole else c.middle({"X": size})
        return self._begin(st, moves, lambda found: self._tip_is(q, found), req.get("mm"))

    def _tip_is(self, q: dict, found: dict) -> tuple[bool, str]:
        got = found["wide"]["round" if q["hole"] else "X"]
        tip = q["said"] + (q["size"] - got if q["hole"] else got - q["size"])
        self.rows = [{"id": "tip", "got": round(tip, 6), "at": None}]
        if abs(tip - q["said"]) > TIP or tip < 0.015:
            return False, f"That would make the tip {self.show(tip)} wide, and it was said to be {self.show(q['said'])}. Is the size right, and was it the right thing that it touched?"
        ok, msg = self.app.probe.keep(tip=round(tip, 5))
        return (True, f"The tip measures as if it were {self.show(tip)} wide: that is kept") if ok else (False, msg)

    # ---- the run log
    def _note(self, req: dict) -> tuple[bool, str]:
        """{rows: [{what, off, good}]}: one line at the last run of this program"""
        rows = req.get("rows")
        rows = [r for r in rows if isinstance(r, dict) and number(r.get("off"), -100, 100) is not None] if isinstance(rows, list) else []
        if not rows:
            return False, "Nothing was measured"
        self._show_mm = req.get("mm") is True
        bad = sorted((r for r in rows if r.get("good") is not True), key=lambda r: -abs(r["off"]))
        plain = lambda r: re.sub(r"[^\w ,.-]", "", str(r.get("what") or ""))[:40]  # noqa: E731
        words = lambda r: f"{plain(r)} {self.show(abs(r['off']))} too {'big' if r['off'] > 0 else 'small'}"  # noqa: E731
        text = f"Measured {len(rows)}: all good" if not bad else f"Measured {len(rows)}, {len(rows) - len(bad)} good: {'; '.join(words(r) for r in bad[:3])}{f' and {len(bad) - 3} more' if len(bad) > 3 else ''}"
        app = self.app
        ok = app.runs.measured(app._file_title(app.backend.program_info()), text)
        return ok, text if ok else "This program is in no list of runs yet"

    # ---- the simulator
    def _play(self, st, req: dict) -> tuple[bool, str]:
        import pretend_block
        q, why = checked(req)
        if q is None:
            return False, why
        off, now = self._off(st), self.app.probe.settings()
        pretend_block.part(q, now["tip"], off, float(st.pos_mach[2]) / self.k() - 0.3, self.k())
        self.app.probe._placed = True
        return True, "A pretend part lies there now, a little off its sizes"
