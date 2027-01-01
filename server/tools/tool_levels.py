"""Which tools are at hand: the short list, what is in reserve, the places of a tool changer, how long fetching takes, and the long list's
own file, the library, for tools that have no number in LinuxCNC's tool table (it holds about a thousand, and T goes up to 999 here).

  levels   {"here": [T, ...], "reserve": [T, ...]}: the short list, and what is in the shop but has to be fetched. All others are "rest".
           Without a short list every ticked tool that isn't in reserve counts as at hand, as it was before there were lists.
  places   {"count": how many tools the changer holds, "in": {"1": T, ...}}. P in LinuxCNC's tool table is another thing and stays as it is.
  fetch    {"reserve": minutes, "rest": minutes}: once for each program and tool; nothing said: 5 and 20 (the planner's own)
These three are kept with the service's other settings of the shop (server.py, _set_tools_out()), by the tool table they go with.

  library  a file for each tool table beside those settings: {"table", "rev", "next", "tools": [["L12", diameter, words], ...], "taken": {"L7": 214}}.
           Diameters are in the table's unit. A tool of it gets the lowest free number, a row in the tool table and a place in the reserve when
           a program (or somebody) takes it; "taken" says which it was, for a page or a program that still knows it by its id, as long as that number is
           that tool. An id is never used twice.

A program's new rows and the program itself are kept in one step or not at all (Undo). server.py holds its lock around all of this.
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import re
import shutil
import sys
import time
from pathlib import Path

import tool_table_io

MOST = 20_000               # tools in the library
PLACES = 400                # of a changer, at the most
LONGEST = 600               # minutes to fetch a tool
WORDS = 200                 # letters that say what a tool is
LEVELS = ("here", "reserve", "rest")
ACTIONS = frozenset({"level", "places", "fetch", "clamp", "library"})
USUAL = {"fetch": {"reserve": 5.0, "rest": 20.0}, "clamp": {"again": 10.0, "loose": 10.0}}       # minutes, as long as nobody has said it (part_cost.js)


def _whole(v, least: int, most: int) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and least <= v <= most


def _number(v, most: float) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and 0 <= v <= most


def read_levels(raw, have) -> dict | None:
    """What of it can be used, of the tools in have; None: nobody has said anything."""
    raw = raw if isinstance(raw, dict) else {}
    here, reserve = ({t for t in raw[k] if _whole(t, 1, 999) and t in have} if isinstance(raw.get(k), list) else set() for k in ("here", "reserve"))
    return {"here": sorted(here), "reserve": sorted(reserve - here)} if here or reserve else None


def read_places(raw, have=None) -> dict:
    """have None: all that is kept, also of places that the changer hasn't got any more"""
    raw = raw if isinstance(raw, dict) else {}
    count, some, seen = raw["count"] if _whole(raw.get("count"), 0, PLACES) else 0, {}, set()
    for k, t in sorted(((int(k), t) for k, t in raw["in"].items() if isinstance(k, str) and re.fullmatch(r"[1-9]\d{0,2}", k)), key=lambda q: q[0]) if isinstance(raw.get("in"), dict) else ():
        if k <= (PLACES if have is None else count) and _whole(t, 1, 999) and t not in seen and (have is None or t in have):
            some[str(k)] = t
            seen.add(t)
    return {"count": count, "in": some}


def read_minutes(of: str, raw) -> dict | None:
    """What fetching a tool, or one clamping more, counts for; None: nobody has said anything, or nothing that can be used"""
    return {k: float(raw[k]) for k in USUAL[of]} if isinstance(raw, dict) and all(_number(raw.get(k), LONGEST) for k in USUAL[of]) else None


def words_of(v) -> str:
    return re.sub(r"[\s\x00-\x1f\x7f]+", " ", v.replace(";", ",")).strip()[:WORDS] if isinstance(v, str) else ""


def _same(d: float, words: str) -> tuple[float, str]:
    """what makes two tools the same one, for a list that comes in twice"""
    return round(d, 4), words.lower()


def number_of(ident) -> int:
    """'L12': 12; 0: that is no tool of the library"""
    m = re.fullmatch(r"L([1-9]\d{0,8})", ident) if isinstance(ident, str) else None
    return int(m[1]) if m else 0


def job_now(cam, taken: dict[str, int]):
    """A program's choices with the numbers that tools of the library have got since (cam["job"]["first"])"""
    job = cam.get("job") if isinstance(cam, dict) else None
    first = job.get("first") if isinstance(job, dict) else None
    if not isinstance(first, list) or not any(isinstance(t, str) and t in taken for t in first):
        return cam
    return {**cam, "job": {**job, "first": list(dict.fromkeys(taken.get(t, t) if isinstance(t, str) else t for t in first if isinstance(t, (str, int))))}}


class Undo:
    """These files as they are now, for when only some of them could be written. The copies are made first: with no room left nothing has changed yet."""

    def __init__(self, paths):
        self._of: list[tuple[Path, Path | None]] = []
        try:
            for p in dict.fromkeys(q.resolve() for q in paths):
                kept = p.with_name(f"{p.name}.undo") if p.is_file() else None
                if kept is not None:
                    shutil.copy2(p, kept)
                self._of.append((p, kept))
        except OSError:
            self.drop()
            raise

    def back(self) -> None:
        for p, kept in self._of:
            try:
                if kept is None:
                    p.unlink(missing_ok=True)
                else:
                    os.replace(kept, p)
            except OSError as e:
                print(f"[tools] {p} could not be put back: {e}", file=sys.stderr)
        self._of = []

    def drop(self) -> None:
        for _p, kept in self._of:
            if kept is not None:
                kept.unlink(missing_ok=True)
        self._of = []


class Library:
    """folder() and table(): asked each time, since both can change under it."""

    def __init__(self, folder, table):
        self._folder, self._table = folder, table
        self._of: tuple = (None, {})            # (which file, as it was when it was read; what is in it)
        self._said: tuple = (None, b"")         # (rev, unit; the answer to a page)

    def path(self) -> Path:
        return self._folder() / f"tool_library-{hashlib.sha256(self._table().encode('utf-8')).hexdigest()[:12]}.json"

    def _now(self) -> dict:
        """{rev, next, tools: {id: (diameter, words)}, taken: {id: T}, broken: why the file can't be used, or ""}"""
        path = self.path()
        try:
            st = path.stat()
            mark = (str(path), st.st_mtime_ns, st.st_size, st.st_ino)
        except OSError:
            return {"rev": 0, "next": 1, "tools": {}, "taken": {}, "broken": ""}
        if self._of[0] == mark:
            return self._of[1]
        out = {"rev": 0, "next": 1, "tools": {}, "taken": {}, "broken": ""}
        try:
            text = path.read_text(encoding="utf-8", errors="replace")
            try:
                raw = json.loads(text)
                if not isinstance(raw, dict) or not isinstance(raw.get("tools"), list):
                    raise ValueError
            except ValueError:
                # nothing of it is lost: the file stays, and is put aside when something is written. Its ids are not given again
                out.update(rev=st.st_mtime_ns // 1_000_000, broken=f"{path.name} can't be read", next=1 + max((int(n) for n in re.findall(r'"L([1-9]\d{0,8})"', text)), default=0))
            else:
                for q in raw["tools"][:MOST]:
                    if isinstance(q, list) and len(q) == 3 and number_of(q[0]) and _number(q[1], 1e4) and q[1] > 0 and words_of(q[2]):
                        out["tools"][q[0]] = (float(q[1]), words_of(q[2]))
                out["taken"] = {k: t for k, t in raw["taken"].items() if number_of(k) and _whole(t, 1, 999)} if isinstance(raw.get("taken"), dict) else {}
                out["rev"] = raw["rev"] if _whole(raw.get("rev"), 1, 10**15) else st.st_mtime_ns // 1_000_000
                out["next"] = max([raw["next"] if _whole(raw.get("next"), 1, 10**9) else 1, *(1 + number_of(k) for k in (*out["tools"], *out["taken"]))])
        except OSError as e:
            out["broken"] = f"{path.name} can't be read: {e.strerror or e}"
        self._of = (mark, out)
        return out

    def _write(self, now: dict) -> None:
        path = self.path()
        path.parent.mkdir(parents=True, exist_ok=True)
        if now["broken"] and path.is_file():
            os.replace(path, path.with_name(f"{path.name}.damaged-{time.strftime('%Y%m%d-%H%M%S')}"))
        body = {"table": self._table(), "rev": max(now["rev"] + 1, int(time.time() * 1000)), "next": now["next"], "tools": [[k, d, w] for k, (d, w) in now["tools"].items()], "taken": dict(list(now["taken"].items())[-2000:])}
        new = path.with_name(f"{path.name}.new")
        new.write_text(json.dumps(body, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        os.replace(new, path)
        self._of = (None, {})

    @property
    def tools(self) -> dict[str, tuple[float, str]]:
        return self._now()["tools"]

    @property
    def taken(self) -> dict[str, int]:
        return self._now()["taken"]

    def says(self) -> dict:
        now = self._now()
        return {"count": len(now["tools"]), "rev": now["rev"], **({"broken": now["broken"]} if now["broken"] else {})}

    def answer(self, units: str) -> bytes:
        """All of it, for a page that keeps it by its rev"""
        now = self._now()
        if self._said[0] != (self.path(), now["rev"], units):
            self._said = ((self.path(), now["rev"], units), json.dumps({"rev": now["rev"], "units": units, "next": now["next"], "taken": now["taken"], "tools": [[k, d, w] for k, (d, w) in now["tools"].items()]}, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
        return self._said[1]

    def back(self, said, have) -> tuple[bool, str]:
        """The library as answer() said it, from a page that kept it (the online copy starts with nothing each time): with its own ids, since programs name tools by them.
        have: the numbers in the table. Only where there is no library yet"""
        now, said = self._now(), said if isinstance(said, dict) else {}
        rows, taken = said.get("tools"), said.get("taken")
        if now["tools"] or now["taken"] or now["broken"]:
            return False, "There is a library already"
        if not isinstance(rows, list) or len(rows) > MOST or not all(isinstance(q, list) and len(q) == 3 and number_of(q[0]) and _number(q[1], 1e4) and q[1] > 0 and words_of(q[2]) for q in rows):
            return False, "The library that was kept can't be read"
        tools = {q[0]: (float(q[1]), words_of(q[2])) for q in rows}
        taken = {k: t for k, t in taken.items() if number_of(k) and k not in tools and _whole(t, 1, 999) and t in have} if isinstance(taken, dict) else {}
        self._write({**now, "tools": tools, "taken": taken, "next": max([now["next"], said["next"] if _whole(said.get("next"), 1, 10**9) else 1, *(1 + number_of(k) for k in (*tools, *taken))])})
        return True, ""

    def add(self, some, others) -> tuple[bool, str, int]:
        """some: [{diameter, comment}]; others: those of the table, [(diameter, words)]. All of them or none; what is there already is not taken twice.
        -> (kept, what to say, how many were new)"""
        if not isinstance(some, list) or not 0 < len(some) <= MOST:
            return False, f"A list of 1 to {MOST} tools is needed", 0
        now = self._now()
        there, tools, n = {_same(d, w) for d, w in (*now["tools"].values(), *others)}, dict(now["tools"]), now["next"]
        for q in some:
            d, w = (q.get("diameter"), words_of(q.get("comment"))) if isinstance(q, dict) else (0, "")
            if not _number(d, 1e4) or d <= 0 or not w:
                return False, f"{w or 'One of them'} {'has no diameter' if w else 'has no words that say what it is'}", 0
            if _same(d, w) not in there:
                there.add(_same(d, w))
                tools[f"L{n}"] = (round(float(d), 5), w)
                n += 1
        new = len(tools) - len(now["tools"])
        if len(tools) > MOST:
            return False, f"The library holds {MOST} tools at the most: with these it would be {len(tools)}", 0
        if new:
            self._write({**now, "tools": tools, "next": n})
        return True, f"{new} tool{'' if new == 1 else 's'} brought into the library{f'. {len(some) - new} were there already' if new < len(some) else ''}", new

    def drop(self, some) -> tuple[bool, str]:
        now = self._now()
        if some == "all":
            some = list(now["tools"])
        if not isinstance(some, list):
            return False, "Which tools are to go?"
        kept = {k: v for k, v in now["tools"].items() if k not in {q for q in some if isinstance(q, str)}}
        gone = len(now["tools"]) - len(kept)
        if gone or now["broken"]:
            self._write({**now, "tools": kept})
        return True, f"{gone} tool{'' if gone == 1 else 's'} taken out of the library"

    def give(self, some: dict[str, int]) -> None:
        """These have a number now"""
        now = self._now()
        self._write({**now, "tools": {k: v for k, v in now["tools"].items() if k not in some}, "taken": {**{k: t for k, t in now["taken"].items() if t not in some.values()}, **some}})

    def others(self, numbers) -> None:
        """These numbers are other tools now, or none: nobody who knows a tool by its id is to get one of them"""
        now = self._now()
        if set(numbers) & set(now["taken"].values()):
            self._write({**now, "taken": {k: t for k, t in now["taken"].items() if t not in numbers}})

    def moved(self, was: int, to: int) -> None:
        now = self._now()
        if was in now["taken"].values():
            self._write({**now, "taken": {k: to if t == was else t for k, t in now["taken"].items() if t != to}})


class ToolLevels:
    """app: the WebConsole, whose table, settings and lock these are"""

    def __init__(self, app, folder):
        self.app = app
        self.library = Library(folder, lambda: str(app.backend.tool_table_path.resolve()))

    # ------------------------------------------------------------------ what is kept
    def _table(self) -> dict:
        return {int(e.tool): e for e in self.app.backend.read_tool_table()}

    def _have(self) -> set[int]:
        return set(self._table()) - self.app.tools_out()

    def _raw(self) -> tuple[set[int], set[int], dict]:
        """(short list, reserve, places) as they are kept: a tool that is not ticked just now comes back with its tick"""
        said = read_levels(self.app._shop("levels"), range(1, 1000)) or {"here": [], "reserve": []}
        return set(said["here"]), set(said["reserve"]), read_places(self.app._shop("places"))

    def says(self) -> dict:
        """for GET /api/tools"""
        have = self._have()
        return {"levels": read_levels(self.app._shop("levels"), have), "places": read_places(self.app._shop("places"), have), "library": self.library.says()}

    def machine(self) -> dict:
        """for the planner: {fetch, clamp, places}, each where it was said"""
        said, count = {of: read_minutes(of, self.app._shop(of)) for of in USUAL}, read_places(self.app._shop("places"))["count"]
        return {**{of: v for of, v in said.items() if v}, **({"places": count} if count else {})}

    def _keep(self, here: set[int], reserve: set[int], places: dict, ticked=()) -> None:
        self.app._set_tools_out(self.app.tools_out() - set(ticked), levels={"here": sorted(here), "reserve": sorted(reserve - here)}, places=places)

    def gone(self, some) -> None:
        """Nothing that was said of these numbers holds any more: the tools were taken out, or are others now"""
        self.library.others(set(some))
        here, reserve, places = self._raw()
        if (here | reserve | set(places["in"].values())) & set(some):
            self._keep(here - set(some), reserve - set(some), {**places, "in": {k: t for k, t in places["in"].items() if t not in some}})

    def renamed(self, was: int, now: int) -> None:
        if was != now:
            self.library.moved(was, now)
        here, reserve, places = self._raw()
        if was != now and was in here | reserve | set(places["in"].values()):
            here, reserve = ({now if t == was else t for t in q} for q in (here, reserve))
            self._keep(here, reserve, {**places, "in": {k: now if t == was else t for k, t in places["in"].items()}})

    # ------------------------------------------------------------------ what a page asks for
    def action(self, act: str, req: dict) -> tuple[bool, str, bool]:
        """-> (done, what to say, the tool table has changed)"""
        try:
            if act == "level":
                return self._level(req.get("tools"), req.get("level"))
            if act == "places":
                return *self._places(req), False
            if act in USUAL:
                now = {**USUAL[act], **(read_minutes(act, self.app._shop(act)) or {}), **{k: req[k] for k in USUAL[act] if k in req}}
                if read_minutes(act, now) is None:
                    return False, f"{'Fetching a tool takes' if act == 'fetch' else 'One more clamping counts as'} 0 to {LONGEST} minutes", False
                self.app._set_tools_out(self.app.tools_out(), **{act: read_minutes(act, now)})
                return True, "", False
            if "drop" in req:
                ok, msg = self.library.drop(req["drop"])
            elif "back" in req:
                ok, msg = self.library.back(req["back"], set(self._table()))
            else:
                ok, msg, _new = self.library.add(req.get("add"), [(float(e.diameter), words_of(str(e.comment or ""))) for e in self._table().values()])
            self.app._tools_rev += 1
            return ok, msg, False
        except OSError as e:
            return False, f"Not kept: {e}", False

    def _level(self, some, level) -> tuple[bool, str, bool]:
        if level not in LEVELS or not isinstance(some, list) or not 0 < len(some) <= 999:
            return False, "A tool is on the short list (here), in reserve, or neither (rest)", False
        table, books = self._table(), {t for t in some if isinstance(t, str)}
        numbers = {t for t in some if _whole(t, 1, 999)}
        if len(numbers) + len(books) < len(set(map(str, some))) or numbers - set(table) or (books - set(self.library.tools)):
            return False, "Not all of these tools are there any more: look at the list again", False
        took = {}
        if books and level != "rest":           # a tool of the library is one of the table from here on
            free = [n for n in range(1, 1000) if n not in table]
            if len(free) < len(books):
                return False, "The tool table is full: delete tools there that you don't use", False
            took = dict(zip(sorted(books, key=number_of), free))
            undo = Undo([self.library.path(), self.app.backend.tool_table_path, self.app._tools_file()])
            try:
                self.take(took)
                self._put(numbers | set(took.values()), level)
            except Exception:
                undo.back()
                raise
            finally:
                undo.drop()
        else:
            self._put(numbers, level)
        return True, ", ".join(f"T{n}" for n in took.values()) + f" {'is its number' if len(took) == 1 else 'are their numbers'} now" if took else "", bool(took)

    def _put(self, some: set[int], level: str) -> None:
        here, reserve, places = self._raw()
        here, reserve = here - some, reserve - some
        if level == "here":
            here |= some
        else:                                   # (it has left the changer as well)
            places = {**places, "in": {k: t for k, t in places["in"].items() if t not in some}}
            reserve |= some if level == "reserve" else set()
        self._keep(here, reserve, places, some if level != "rest" else ())

    def _places(self, req: dict) -> tuple[bool, str]:
        """{count} or {in} or both. What is typed into a place is on the short list from then on; loaded: true: it went in for one program, and the
        short list stays as it is. A tool that leaves its place stays on the list it is on."""
        here, reserve, places = self._raw()
        count = req.get("count", places["count"])
        if not _whole(count, 0, PLACES):
            return False, f"A changer has 0 to {PLACES} places"
        if "in" not in req:
            self._keep(here, reserve, {**places, "count": count})
            return True, ""
        said, table, some = req["in"], self._table(), {}
        if not isinstance(said, dict):
            return False, "Which tool is in which place did not arrive"
        for k, t in said.items():
            if t in (None, "", 0):
                continue
            if not (isinstance(k, str) and re.fullmatch(r"[1-9]\d{0,2}", k) and int(k) <= count):
                return False, f"There is no place {str(k)[:8]}: the changer has {count}"
            if not _whole(t, 1, 999) or t not in table:
                return False, f"T{str(t)[:8]} is not in the tool table"
            was = next((q for q, n in some.items() if n == t), None)
            if was:
                return False, f"T{t} is in place {was} and in place {k}"
            some[k] = t
        new = set() if req.get("loaded") is True else set(some.values()) - set(places["in"].values())
        self._keep(here | new, reserve, {"count": count, "in": {**{k: t for k, t in places["in"].items() if int(k) > count and t not in some.values()}, **some}}, some.values())
        return True, ""

    # ------------------------------------------------------------------ tools of the library that a program takes
    def check(self, said) -> tuple[dict[str, int], dict | None]:
        """said: [{lib, tool}], what the planner gave out by what the page knew. -> ({id: T} that need a row, None), or ({}, the answer why not): then the
        page plans again with what is there now"""
        if not said:
            return {}, None
        if not isinstance(said, list) or len(said) > 200 or not all(isinstance(q, dict) and number_of(q.get("lib")) and _whole(q.get("tool"), 1, 999) for q in said):
            return {}, {"ok": False, "message": "The tools that this program takes from the library can't be read"}
        table, taken, some = self._table(), self.library.taken, {}
        for q in said:
            lib, n = q["lib"], q["tool"]
            if taken.get(lib) == n and n in table:
                continue                        # somebody else has just given it this very number
            if lib in some or n in some.values():
                return {}, {"ok": False, "message": f"T{n} would be two tools: nothing was saved"}
            if lib not in self.library.tools or n in table:
                return {}, {"ok": False, "retake": True, "message": f"T{n} was given to another tool meanwhile: make the program again"}
            some[lib] = n
        return some, None

    def take(self, some: dict[str, int]) -> None:
        """Rows for them in the tool table, and out of the library: in reserve from now on. Raises OSError: the caller puts all back (Undo)"""
        if not some:
            return
        table, tools = self._table(), self.library.tools
        rows = [{"tool": n, "pocket": n, "diameter": tools[lib][0], "z_offset": 0.0, "comment": tools[lib][1]} for lib, n in some.items()]
        self.app._pockets(rows, [{}] * len(rows), table)
        # (the row first: should the power go in between, the tool is in both places, and not in none)
        tool_table_io.bring_tools(self.app.backend.tool_table_path, rows)
        self.library.give(some)
        self.app._forget_lengths(some.values())          # (its number may have been that of a tool whose row was taken out in another program)
        here, reserve, places = self._raw()
        self._keep(here - set(some.values()), reserve | set(some.values()), {**places, "in": {k: t for k, t in places["in"].items() if t not in some.values()}}, some.values())
