"""Whose length can be trusted, and the rest of a program from a tool change on.

A length means nothing by itself: it counts from the tool that Z zero was set with. So lengths come in
sets. Setting Z zero with a tool nothing is known of starts a new set; a tool touched off against that
zero joins it; and only tools of the set that the present zero belongs to are known. A zero set another
way (typed in, another page, a new home) belongs to no set, and then no length is known: the operator is
asked, which costs a minute where a wrong guess costs a tool.
A program for a whole part has a zero for each holding, in work offsets of their own (turned_zero.py). Those that were worked out from the
set's zero, or set with a tool of the set, belong to it as well (zeros): the tools are known in all of them.

Where tools do not stay in their holders, a length ends when the next tool goes in.

A tool setter on the table (tool_setter.py) has a number of its own in a set: the tie. It ends with the set, and with the machine's home.

LinuxCNC cannot jog while it waits in M6. To touch a tool off at its change the run is ended there and
the rest is started as a program of its own (rest_of), with every line on its old number.
"""
from __future__ import annotations

import re
import time
from functools import lru_cache

NEAR = 2e-4             # lengths and zeros this close (inch) are the same


class ToolLengths:
    def __init__(self, data: dict | None = None):
        d = data if isinstance(data, dict) else {}
        self.holders = d.get("holders") is True          # tools stay in their holders: lengths are kept
        self.set = int(d["set"]) if isinstance(d.get("set"), int) else 0
        self.zero = self._pair(d.get("zero"))            # (work offset number, its Z) the set belongs to
        more = d.get("zeros") if isinstance(d.get("zeros"), dict) else {}
        self.zeros = {int(k): float(v) for k, v in more.items() if str(k).isdigit() and isinstance(v, (int, float))} if self.zero else {}      # and the other offsets that do
        self.inside = d["inside"] if isinstance(d.get("inside"), int) else 0
        self.tie = self._pair(d.get("tie"))              # (set, the setter's number in it)
        self.tools: dict[int, dict] = {}
        for k, v in (d.get("tools") if isinstance(d.get("tools"), dict) else {}).items():
            if str(k).isdigit() and isinstance(v, dict) and isinstance(v.get("set"), int) and isinstance(v.get("z"), (int, float)):
                self.tools[int(k)] = {"set": v["set"], "z": float(v["z"]), "at": float(v.get("at") or 0), **({"said": True} if v.get("said") else {})}

    @staticmethod
    def _pair(v):
        ok = isinstance(v, (list, tuple)) and len(v) == 2 and all(isinstance(x, (int, float)) for x in v)
        return (int(v[0]), float(v[1])) if ok else None

    def data(self) -> dict:
        return {"holders": self.holders, "set": self.set, "zero": list(self.zero) if self.zero else None, "zeros": {str(k): v for k, v in sorted(self.zeros.items())}, "inside": self.inside, "tie": list(self.tie) if self.tie else None,
                "tools": {str(k): v for k, v in sorted(self.tools.items())}}

    def _same_zero(self, zero) -> bool:
        mine = self.zero[1] if self.zero and zero and self.zero[0] == zero[0] else self.zeros.get(zero[0]) if zero else None
        return bool(self.zero and mine is not None and abs(mine - zero[1]) < NEAR)

    def carried(self, zero, to) -> None:
        """Another work offset was set from this zero, by a difference that is known: its lengths count there, too."""
        if self._same_zero(zero):
            self.zeros[int(to[0])] = float(to[1])
        else:
            self.zeros.pop(int(to[0]), None)

    def _has(self, tool: int, table_z: float | None) -> bool:
        t = self.tools.get(tool)
        return bool(t and table_z is not None and abs(t["z"] - table_z) < NEAR and (self.holders or self.inside == tool))

    def known(self, tool: int, table_z: float | None, zero) -> bool:
        return self._same_zero(zero) and self._has(tool, table_z) and self.tools[tool]["set"] == self.set

    def spindle(self, tool: int) -> bool:
        """The tool LinuxCNC says is in the spindle; True when that ended a length."""
        if not self.inside or tool == self.inside:
            return False
        gone, self.inside = self.inside, 0
        if self.holders:
            return False
        return self.tools.pop(gone, None) is not None

    def unhomed(self) -> bool:
        """The machine's own zero is lost, and with it the place of the work zero."""
        had, self.zero, self.zeros = self.zero, None, {}
        return self.untie() or had is not None

    def tied(self, zero) -> float | None:
        """The setter's number, when the present zero belongs to the set that it was found in."""
        return self.tie[1] if self.tie and self.tie[0] == self.set and self._same_zero(zero) else None

    def tie_to(self, number: float) -> None:
        self.tie = (self.set, float(number))

    def untie(self) -> bool:
        had, self.tie = self.tie, None
        return had is not None

    def _new_set(self, zero) -> None:
        self.set = max([self.set, *(t["set"] for t in self.tools.values())]) + 1
        self.zero, self.zeros = zero, {}

    def zeroed(self, tool: int, table_z: float, zero) -> None:
        """Z zero was set with this tool."""
        if self._has(tool, table_z):
            same = self.tools[tool]["set"] == self.set
            if same and self.zero and self.zero[0] != zero[0]:
                self.zeros[self.zero[0]] = self.zero[1]
            if not same:
                self.zeros = {}
            self.zeros.pop(zero[0], None)
            self.set, self.zero = self.tools[tool]["set"], zero
            if not self.touched(tool):          # the zero counts from this tool now, and the setter's number from the others
                self.untie()
        else:
            self._new_set(zero)
        self._note(tool, table_z)

    def measured(self, tool: int, table_z: float, zero, said: bool = False) -> None:
        """This tool was touched off against the present zero (said: the operator says that its length is right)."""
        if not self._same_zero(zero):
            self._new_set(zero)
        self._note(tool, table_z, said)

    def touched(self, tool: int) -> bool:
        """Its length was measured, and not taken on somebody's word."""
        return tool in self.tools and not self.tools[tool].get("said")

    def forget(self, tool: int) -> None:
        """Another cutter is in it. The others of its set stay: they count from the zero, not from this tool.
        But a zero set with the new cutter starts a new set."""
        self.tools.pop(tool, None)
        if self.inside == tool:
            self.inside = 0

    def _note(self, tool: int, table_z: float, said: bool = False) -> None:
        if not self.holders:
            self.tools.clear()
        self.inside = tool
        self.tools[tool] = {"set": self.set, "z": float(table_z), "at": round(time.time()), **({"said": True} if said else {})}


# ---------------------------------------------------------------------- the rest of a program
_COMMENT = re.compile(r"\([^)]*\)|;.*")
_TOOL = re.compile(r"(?<![A-Z#<_])T(\d+)(?![\d.])")
_M6 = re.compile(r"(?<![A-Z#<_])M0?6(?!\d)")
_CHANGE = re.compile(r"^(?:N\d+)?(?:T(\d+)M0?6|M0?6T(\d+))(?!\d)")
_CALL = re.compile(r"^(?:N\d+)?O<[^>]+>CALL")
_BRANCH = re.compile(r"^(?:N\d+)?O\d+(?:IF|ELSEIF|ELSE|ENDIF)")
_MODAL = re.compile(r"^(?:N\d+)?(?:G(?:17|18|19|20|21|40|49|5[4-8]|59(?:\.[1-3])?|61(?:\.1)?|64(?:P[.\d]+)?(?:Q[.\d]+)?|80|90(?:\.1)?|91\.1|94)(?!\.?\d))+$")
_OFFSET = re.compile(r"^(?:N\d+)?G10L2P\d(?:[XYZR][-+]?[.\d]+)+$")          # a work offset given in numbers: may be said again
_CUT = re.compile(r"^(?:N\d+)?(?:G0*[0-4](?!\.?\d)|[XYZIJKRFPSMGTDH][-+.\d\[#])")
_NOT_CUT = re.compile(r"G(?:10|28|30|33|38|43\.\d|5[0-2]|6[1489]|76|9[1-35-9])(?!\d)|M(?:0?2|30|6[126]|7[0-3]|98|99|1\d\d)(?!\d)")
_COMP = re.compile(r"G4([012])(?:\.1)?(?!\d)")
_WCS = re.compile(r"G5([4-9])(?:\.([123]))?(?!\d)")
_LENGTH = re.compile(r"G(43|49)(?!\.?\d)")
_Z_MOVE = re.compile(r"Z[-+.\d\[#]")


def _bare(line: str) -> str:
    return re.sub(r"\s+", "", _COMMENT.sub("", line)).upper()


# a move and its feed, and nothing else
_PLACE = re.compile(r"(?:G0?[0-3](?![\d.])\s*)?(?:[XYZIJF]\s*-?[\d.]+\s*)+")


@lru_cache(maxsize=2)
def _telling(gcode: str) -> list[tuple[int, str, str]]:
    """[(line number, the line bare, the line)] without the empty ones. Of moves that follow each other only the first, the first in Z and
    the last with a feed: the others say nothing about tools and settings, and over curved faces there are hundreds of thousands of them."""
    out, seen, fed = [], 0, None      # seen: the line before was no move, one, one after a move in Z; fed: the last one with a feed
    for i, raw in enumerate(gcode.splitlines(), 1):
        place = _PLACE.fullmatch(raw)
        if place:
            if seen == 2 or (seen and "Z" not in raw):
                if "F" in raw:
                    fed = (i, _bare(raw), raw)
                continue
            seen = 2 if "Z" in raw else 1
        if fed:
            out.append(fed)
            fed = None
        b = _bare(raw)
        if b:
            seen = seen if place else 0
            out.append((i, b, raw))
    return out + [fed] if fed else out


def stops(gcode: str) -> list[dict]:
    """The tool changes of the main program: {line, tool, h, wcs}, for the caller to add to.

    h is the length offset number in force at the tool's first move in Z (0: the program uses no length for
    it), wcs the work offset number then (0: whatever is active)."""
    return [dict(s) for s in _stops(gcode)]


@lru_cache(maxsize=2)
def _stops(gcode: str) -> list[dict]:
    out: list[dict] = []
    pending = h = wcs = 0
    open_ = None                      # the change whose first Z move has not come yet
    for i, b, _raw in _telling(gcode):
        m = _TOOL.search(b)
        if m and not _CALL.match(b):
            pending = int(m[1])
        if _M6.search(b) and not _CALL.match(b):
            open_ = {"line": i, "tool": pending, "h": h, "wcs": wcs}
            out.append(open_)
        for g in _LENGTH.finditer(b):
            if g[1] == "49":
                h = 0
            else:
                n = re.search(r"H(\d+)", b)
                h = int(n[1]) if n else pending
        for g in _WCS.finditer(b):
            wcs = int(g[1]) - 3 + (int(g[2]) if g[2] else 0)
        if open_ is not None:
            open_.update(h=h, wcs=wcs)
            if _CALL.match(b) or _Z_MOVE.search(b):
                open_ = None
    return [s for s in out if s["tool"]]


def changes(gcode: str) -> list[tuple[int, int]]:
    """[(line number, tool)] of the tool changes of the main program."""
    return [(s["line"], s["tool"]) for s in stops(gcode)]


def _n(v: float) -> str:
    return f"{v:.4f}".rstrip("0").rstrip(".") if abs(v) >= 5e-5 else "0"


def rest_of(gcode: str, line: int, at=None, lift: float | None = None, *, only_why: bool = False, longest: int = 0) -> tuple[str | None, str]:
    """(the program from the tool change on this line, '') or (None, why not).

    What comes before is left out, and every line keeps its number. Settings made before the change stay
    (units, planes, work offsets, the last feed, speed and coolant). The tool starts wherever the operator
    left it, touching the part or down in a cut, so it first goes up to `lift` (when it is lower), then over
    `at`, where the whole program stands at this change, and down to it: from there on both do the same.
    at (x, y, z) and lift are in inches in the program's coordinates. only_why: '' instead of the program.
    longest: the length offset that counts on that way, where the tool that is still in the spindle is longer than the one that comes in: with the other's length its tip would go into the part.

    Where the machine waits just before the change (M0), somebody has turned the part or put another one in, and the work offset may be another one: then it only
    goes up, and the program itself finds its way from there.

    A program that does anything more before the change, such as setting variables or moving the zero, can
    only be run whole."""
    found, told = _stops(gcode), _telling(gcode)
    here = next((s for s in found if s["line"] == line), None)
    if here is None:
        return None, "No tool change on that line"
    if not any(i == line and _CHANGE.match(b) for i, b, _raw in told):
        return None, "The tool and its change are on two lines"
    if here["line"] == found[0]["line"]:
        return "" if only_why else "\n".join(gcode.splitlines()) + "\n", ""
    keep, depth, last, comp, mm = [], 0, {}, False, False
    zero = moved_in = None            # the work offset now, and when the tool last moved
    waited = False                    # the machine waits after that move
    for i, b, raw in told:
        if i >= line:
            break
        for g in re.finditer(r"G(20|21)(?!\.?\d)", b):
            mm = g[1] == "21"
        for g in _WCS.finditer(b):
            zero = g[0]
        for g in _COMP.finditer(b):
            comp = g[1] != "0"
        if b == "%":
            keep.append(raw)
        elif _MODAL.match(b) or _OFFSET.match(b):
            keep.append(raw.strip())
        elif _BRANCH.match(b):
            depth += "ENDIF" not in b and "ELSE" not in b
            depth -= "ENDIF" in b
        elif _CALL.match(b) or _CHANGE.match(b) or (_CUT.match(b) and not _NOT_CUT.search(b)):
            if not _CHANGE.match(b) and re.search(r"G(?:17|18|19|20|21|5[4-9]|90|94)(?!\.?\d)", b):
                return None, f"Line {i} changes a setting while it moves"
            if _CALL.match(b) or re.search(r"[XYZ][-+.\d\[#]", b):
                moved_in, waited = zero, False
            waited = waited or bool(re.match(r"(?:N\d+)?M0?0(?!\d)", b))
            if not _CALL.match(b):
                for k, v in re.findall(r"([FS])(\d*\.?\d+)", b):
                    last[k] = k + v
                for v in re.findall(r"M0?([789])(?!\d)", b):
                    last["M"] = "M" + v
        else:
            return None, f"Line {i} does something that the rest may need: {raw.strip()[:60]}"
    if depth:
        return None, "The tool change is inside a condition"
    if comp:
        return None, "Cutter compensation is on over the tool change"
    if at is not None and moved_in is not None and zero != moved_in and not waited:
        return None, "The program goes to another work offset just before this tool"
    after = [b for i, b, _raw in told if i >= line]
    first = next((b for b in after if _CALL.match(b) or re.search(r"[XYZ][-+.\d\[#]", b)), "")
    if first and not _CALL.match(first) and not re.search(r"G0*[0-3](?!\.?\d)", first):
        return None, "The move after the tool change goes on in the way of the one before"
    if here["h"] and not any(_LENGTH.search(b) for b in after[:after.index(first) + 1 if first else None]):
        return None, "The tool goes on with the length of the one before"
    if last.get("M") == "M9":
        last.pop("M")
    if at is not None:
        k = 25.4 if mm else 1.0
        x, y, z = (float(v) * k for v in at)
        up = _n(max(z, float(lift) * k if lift is not None else z))
        # the change line sets the length too, but only after these moves
        keep += [f"G43 H{longest or here['h']}" if here["h"] else "G49", "G90 G94", f"G0 Z[[#5422 + {up} + ABS[#5422 - {up}]] / 2]", *([] if waited else [f"G0 X{_n(x)} Y{_n(y)}", f"G0 Z{_n(z)}"])]
    if last:                          # after the settings: G94 makes LinuxCNC forget the feed
        keep.append(" ".join(last[k] for k in sorted(last)))
    if len(keep) > line - 1:
        return None, "There is no room before this tool change"
    if only_why:
        return "", ""
    lines = gcode.splitlines()
    return "\n".join([""] * (line - 1 - len(keep)) + keep + lines[line - 1:]) + "\n", ""
