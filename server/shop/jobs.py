"""Today's jobs: the programs somebody wants to cut, how many of each, and how many are done. Kept here, so that every page shows the same.

  GET  /api/jobs                  the whole list as it is now (day() below)
  GET  /api/jobs/program?name=    what a page needs of a program to work out its facts: {ok, name, of, script, tools, with, sawn, other_side, material}
  POST /api/jobs                  {"action": ...}
       add      name, many: parts wanted (its other sides come with it). It is there already: that many more
       many     id, many | done  id, by: so many more or less are done | drop  id | clear  what: "done" | "all"
       first    id, on: this one comes first | by  id, at: seconds since 1970, or null: it is wanted by then
       move     id, before: another one's id, or null: to the end. From then on the order is the person's | quickest: the order that takes the least time again
       seen     id: what was said about its program ("made again") was read
       facts    id, of, facts: what a page has worked out about its program (page/today/jobs_facts.js)
       hours    from, to, breaks, ...: when somebody works here (jobs_hours.py). All of it, as it is to be
       instead  name, of: [[id, how many]]: a program that cuts several of the jobs' parts out of one plate is put here in their place

Each request changes one thing of the list as it is by then, never the whole list, so two pages at once don't undo each other. Nothing here moves the machine or
loads a program: a page does that with /api/catalog, as for any other program.

A job goes on by itself when a run of its program has finished (run_log.py). A run that was stopped doesn't count; one that was taken up again in the middle
counts once, when it ends. The order is that of jobs_order.py, worked out anew when something on the list has changed and not because time has gone by.

What is known of a program (its tools, how far they stick out, its block, how that is held, its minutes) is worked out by a page, with the same code as the setup
sheet, and kept here with a mark of the program it is about. The marks also say that a program was changed, made again or deleted since.

The file: {"next": the next id, "hand": the order is the person's, "order": [ids], "hours": those of jobs_hours.py, "jobs": [{id, program, mark, many, done, counted: the last finished run that is in
"done", ran: the last run, first: 0 or which one was pinned earlier, by, facts}]}. No names, no prices.
"""
from __future__ import annotations

import json
import math
import re
import shutil
import sys
import threading
import time
from pathlib import Path

from console_core import program_mark
from jobs_hours import read_hours, work_until
from jobs_order import Before, Shop, changer_plan, fine, job_of, plan_tools, quickest, row_of, walk
from usual import usual

MOST = 60               # jobs
PARTS = 100_000         # of one job
SETUP, NEXT = float(usual("price", "setup")), float(usual("price", "next"))  # minutes for a set-up and to clamp the next block, as long as the shop has not said it (Price)
LOAD = 2.0              # minutes to put a tool into a changer by hand
PAST = 24 * 3600        # seconds that a run which has ended is still told of
CUTS = 400              # tools of one program, one after the other, whose minutes are kept
RUNS = 5                # its own last runs say how long a program takes


def _number(v, least: float, most: float) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and least <= v <= most


def _whole(v, least: int, most: int) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and least <= v <= most


def _words(v, most: int) -> str:
    return re.sub(r"[\x00-\x1f\x7f]+", " ", v).strip()[:most] if isinstance(v, str) else ""


def _stem(name) -> str:
    return Path(str(name)).stem.lower()


def _median(some: list[float]) -> float:
    s, n = sorted(some), len(some)
    return (s[(n - 1) // 2] + s[n // 2]) / 2


def read_facts(raw) -> dict | None:
    """What a page says of a program, as far as it makes sense; None: it doesn't.
    minutes: to cut one; order: its tools one after another; tools: [[T, how far it sticks out at least, or 0: nobody has worked it out, how deep it goes, what else it
    has to be]]; with: {T: [diameter, words]}: what its tools were when it was made; size: of the block, all in inches; guess: that is a guess from its path; mm: its units; cuts: [[T, minutes]]: how long each tool cuts, one after the other;
    stops: [[minutes from the start, "turn" | "stop"]]: where it waits for somebody on its way; can: there is a part behind it that can be made again; material, held, zero: in words; how: what of "held" makes a new set-up when it is another"""
    if not isinstance(raw, dict) or not _number(raw.get("minutes"), 0, 1e5) or not isinstance(raw.get("order"), list) or not isinstance(raw.get("tools"), list):
        return None
    size, cuts, stops = raw.get("size"), raw.get("cuts"), raw.get("stops")
    return {"minutes": round(float(raw["minutes"]), 3), "order": row_of([t for t in raw["order"][:5000] if _whole(t, 1, 99999)]),
            "tools": [[t[0], round(float(t[1]), 4), round(float(t[2]), 4), _words(t[3], 200)] for t in raw["tools"][:200] if isinstance(t, list) and len(t) == 4 and _whole(t[0], 1, 99999) and _number(t[1], 0, 100) and _number(t[2], -100, 100)],
            "size": [round(float(v), 4) for v in size] if isinstance(size, list) and len(size) == 3 and all(_number(v, 0, 1e4) for v in size) else [],
            "with": {str(int(t)): [round(float(v[0]), 5), _words(v[1], 80)] for t, v in list(raw["with"].items())[:200] if re.fullmatch(r"[1-9]\d{0,4}", str(t)) and isinstance(v, list) and len(v) == 2 and _number(v[0], 0, 100)} if isinstance(raw.get("with"), dict) else {},
            "cuts": [[c[0], round(float(c[1]), 3)] for c in cuts] if isinstance(cuts, list) and len(cuts) <= CUTS and all(isinstance(c, list) and len(c) == 2 and _whole(c[0], 1, 99999) and _number(c[1], 0, 1e5) for c in cuts) else [],
            "stops": [[round(float(q[0]), 3), q[1]] for q in stops[:CUTS] if isinstance(q, list) and len(q) == 2 and _number(q[0], 0, 1e5) and q[1] in ("turn", "stop")] if isinstance(stops, list) else [], "can": raw.get("can") is True,
            "guess": raw.get("guess") is True, "mm": raw.get("mm") is True, **{k: _words(raw.get(k), n) for k, n in (("material", 60), ("held", 900), ("zero", 200), ("how", 300))}}


# ------------------------------------------------------------------ how long things take here
def real_factor(rows: list[dict]) -> float:
    """How many times as long as planned programs take here (realFactor() in page/run/next_runs.js): from 3 finished runs on"""
    def ratio(r):
        taken = sum(t["cut"] * (t["feed"][0] / 100 - 1) for t in r["tools"] if t.get("said") in ("program", "always"))
        return (r["cut"] + taken) / r["plan"]
    good = [r for r in rows if r["ended"] == "finished" and (r.get("plan") or 0) > 0.2 and r["cut"] > 0][:10]
    try:
        f = round(max(0.5, min(3.0, _median([ratio(r) for r in good]))), 2) if len(good) >= 3 else 1.0
    except (KeyError, TypeError, IndexError):
        return 1.0
    return 1.0 if abs(f - 1) < 0.05 else f


def change_time(rows: list[dict], said: float) -> float:
    """Minutes a tool change takes: as it was here, from 5 of them on, else as somebody said"""
    took = [m for r in rows for t, m in reversed(r.get("changes") or []) if t > 0 and m >= 0.02][:30]
    return min(30.0, _median(took)) if len(took) >= 5 else said


def whole_piece(rows: list[dict], i: int) -> bool:
    """rows: the runs of one program, the newest first. Whether the one at i, which has finished, has finished a piece: begun at the top, or in the middle where the one before it was
    stopped, and that one too was begun like this. A cut that is made once more on a finished piece is none, also when it was stopped and taken up again."""
    while rows[i].get("from"):
        i += 1
        if i >= len(rows) or rows[i]["ended"] == "finished":
            return False
    return True


class Jobs:
    """app: server.py's WebConsole. path: None: nothing is written, the list lasts as long as the console."""

    def __init__(self, app, path: Path | None = None):
        self.app, self.path = app, Path(path) if path else None
        self.version = 0                    # another one when the list has changed: pages ask again then
        self._lock = threading.RLock()
        self._kept: dict | None = None
        self._stamp = None
        self._known: dict[str, tuple] = {}  # file -> (its stamps, what is known of it)
        self._order: tuple = (None, [], True)       # (what it was worked out for, the ids, whether it is certain)

    # ------------------------------------------------------------------ the file
    def _look(self):
        try:
            st = self.path.stat()
            return st.st_mtime_ns, st.st_size
        except (OSError, AttributeError):
            return None

    @staticmethod
    def _read(raw) -> dict:
        raw = raw if isinstance(raw, dict) else {}
        jobs = []
        for j in raw["jobs"][:MOST] if isinstance(raw.get("jobs"), list) else []:
            if isinstance(j, dict) and _whole(j.get("id"), 1, 10 ** 9) and isinstance(j.get("program"), str) and j["program"] and j["id"] not in [q["id"] for q in jobs]:
                jobs.append({"id": j["id"], "program": j["program"][:120], "mark": str(j.get("mark") or "")[:16], "many": j["many"] if _whole(j.get("many"), 1, PARTS) else 1, "done": j["done"] if _whole(j.get("done"), 0, 10 * PARTS) else 0,
                             **{k: j[k] if _whole(j.get(k), 0, 10 ** 16) else 0 for k in ("counted", "ran", "first")}, "by": int(j["by"]) if _number(j.get("by"), 0, 1e11) else None,
                             "of": str(j.get("of") or "")[:80], "facts": read_facts(j.get("facts"))})
        ids = [j["id"] for j in jobs]
        return {"next": max([raw["next"] if _whole(raw.get("next"), 1, 10 ** 9) else 1, *(i + 1 for i in ids)]), "hand": raw.get("hand") is True, "hours": read_hours(raw.get("hours"))[0], "order": [i for i in raw["order"] if i in ids] if isinstance(raw.get("order"), list) else [], "jobs": jobs}

    def _now(self) -> dict:
        if self._kept is None or (self.path is not None and self._look() != self._stamp):
            raw = None
            if self.path is not None:
                try:
                    raw = json.loads(self.path.read_text(encoding="utf-8"))
                    if not isinstance(raw, dict) or not isinstance(raw.get("jobs"), list):
                        raise ValueError("there is no list in it")
                except FileNotFoundError:
                    pass
                except (OSError, ValueError, RecursionError) as e:
                    print(f"[jobs] the list can't be read, and is begun anew: {e}", file=sys.stderr)
                    try:
                        shutil.copyfile(self.path, self.path.with_name(f"{self.path.name}.damaged"))
                    except OSError:
                        pass
            self._kept, self._stamp = self._read(raw), self._look()
        return self._kept

    def _write(self, now: dict) -> None:
        self.version += 1
        self._kept = now
        if self.path is None:
            return
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            new = self.path.with_name(f"{self.path.name}.new")
            new.write_text(json.dumps(now, separators=(",", ":")), encoding="utf-8")
            new.replace(self.path)
        except OSError as e:
            print(f"[jobs] not written, kept until the console ends: {e}", file=sys.stderr)
        self._stamp = self._look()

    # ------------------------------------------------------------------ what is known of a program
    def _file(self, files: dict, name: str) -> Path | None:
        """One name is one program, whatever its ending: made again the other way, NAME.dp is NAME.ngc"""
        some = files.get(_stem(name), [])
        return next((p for p in some if p.name.lower() == name.lower()), some[0] if some else None)

    def _files(self) -> dict[str, list[Path]]:
        out: dict[str, list[Path]] = {}
        for p in self.app.backend.list_catalog():
            out.setdefault(p.stem.lower(), []).append(p)
        return out

    def _of(self, p: Path) -> dict:
        """{of: a mark of the program and its part, mark: of what it does, made: it is as it was made from its part, each: parts at a time, plate, first: the first side's name, or ""}"""
        side = p.with_name(f"{p.stem}.cad.json")
        try:
            a, b = p.stat(), side.stat() if side.is_file() else None
            stamp = (a.st_mtime_ns, a.st_size, b and (b.st_mtime_ns, b.st_size))
            had = self._known.get(str(p))
            if had and had[0] == stamp:
                return had[1]
            raw = json.loads(side.read_text(encoding="utf-8")) if b else {}
        except (OSError, ValueError):
            raw = {}
            stamp = None
        raw = raw if isinstance(raw, dict) else {}
        try:
            mark = program_mark(p.read_text(encoding="utf-8", errors="replace"), p.suffix.lower() == ".dp")
        except (OSError, ValueError):
            mark = ""
        o = self.app._file_origin(p)
        out = {"of": f"{mark[:16]}.{stamp[2][0] if stamp and stamp[2] else 0}", "mark": mark[:16], "made": bool(mark) and raw.get("made_text") == mark, "each": self.app._how_many(raw), "plate": self.app._out_of_plate(raw),
               "first": o["based"] if o["other_side"] else ""}
        if stamp:
            self._known[str(p)] = (stamp, out)
        return out

    def _stale(self, p: Path, first: str) -> bool:
        try:
            return not self.app._of_same_part(first, json.loads(p.with_name(f"{p.stem}.cad.json").read_text(encoding="utf-8")))
        except (OSError, ValueError):
            return False

    def _sides(self, files: dict, p: Path) -> list[Path]:
        """The programs for its other sides that are still for this part, the newest for each side"""
        by: dict[str, Path] = {}
        for q in (q for some in files.values() for q in some):
            o = self.app._file_origin(q)
            if o["other_side"] and o["based"].lower() == p.stem.lower() and not self._stale(q, p.stem):
                k = o.get("face", "")
                if k not in by or q.stat().st_mtime > by[k].stat().st_mtime:
                    by[k] = q
        return sorted(by.values(), key=lambda q: q.stat().st_mtime)

    def program(self, name: str) -> dict:
        p = next((q for q in self.app.backend.list_catalog() if q.name == name), None)
        if p is None:
            return {"ok": False, "message": f"{name} is not in the list of programs"}
        it = self._of(p)
        try:
            raw = json.loads(p.with_name(f"{p.stem}.cad.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            raw = {}
        raw = raw if isinstance(raw, dict) else {}
        cam, cuts = (raw.get(k) if isinstance(raw.get(k), dict) else {} for k in ("part_cam", "part_cuts"))
        return {"ok": True, "name": p.name, "of": it["of"], "script": str(raw.get("part_script") or ""), "tools": cuts["tools"] if isinstance(cuts.get("tools"), list) else [], "with": raw["made_with"] if isinstance(raw.get("made_with"), dict) else {}, "sawn": cam.get("sawn") if isinstance(cam.get("sawn"), dict) else None,
                "other_side": bool(it["first"]), "material": str(raw.get("material") or cam.get("material") or "")[:60]}

    def sides_of(self, name: str) -> dict | None:
        """The programs that a part takes, its first side first, for its price on a quote (papers.py). None: it is not in the list"""
        files = self._files()
        p = next((q for some in files.values() for q in some if q.name == name), None)
        with self._lock:
            first = self._file(files, f"{self._of(p)['first']}.ngc") if p and self._of(p)["first"] else None
            p = first or p
            if p is None:
                return None
            sides = [{"name": q.stem, "file": q.name, "many": self._of(q)["each"], "plate": self._of(q)["plate"]} for q in (p, *self._sides(files, p))]
        return {"ok": True, "name": p.stem, "sides": sides, "material": self.program(p.name)["material"]}

    # ------------------------------------------------------------------ the machine and the shop
    def _shop(self) -> dict:
        """What the console knows by itself. The only place that takes its lock, and never while the list's own is held."""
        app = self.app
        with app._lock:
            rows, sim, run = app.runs.newest(), bool(app.runs.sim), app.runs.now
            now = {"program": run["program"], "cut": run["cut"] / 60} if run else None
            said, price = app.change_minutes(), app.facts.price()
            tool, info = int(app.backend.poll().tool_in_spindle or 0), app.backend.program_info()
            loaded = _stem(app._file_title(info)), app._mark(info)
            levels = getattr(app, "levels", None)           # the changer's places (tool_levels.py), where there are any
            places = (levels.says().get("places") if levels is not None else None) or {}
        rows = [r for r in rows if bool(r.get("sim")) == sim]
        count = places.get("count") or 0
        return {"rows": rows, "now": now, "change": change_time(rows, said), "factor": real_factor(rows), "places": count, "tool": tool, "open": loaded, "in": {int(k): t for k, t in places.get("in", {}).items()} if count else {},
                "setup": price.get("setup", SETUP), "next": price.get("next", NEXT), "assumed": [k for k in ("setup", "next") if k not in price]}

    def _count(self, now: dict, rows: list[dict], files: dict) -> bool:
        """The runs that have finished since are added to what is done"""
        new = False
        for j in now["jobs"]:
            own = [r for r in rows if _stem(r["program"]) == _stem(j["program"])]
            if own and own[0]["id"] > j["ran"]:
                j["ran"], new = own[0]["id"], True
            for i in range(len(own) - 1, -1, -1):
                if own[i]["ended"] != "finished" or own[i]["id"] <= j["counted"]:
                    continue
                j["counted"], new = own[i]["id"], True
                p = self._file(files, j["program"])
                if whole_piece(own, i):
                    j["done"] = min(10 * PARTS, j["done"] + (self._of(p)["each"] if p else 1))
        return new

    def _minutes(self, j: dict, mark: str, shop: dict) -> float | None:
        """One go of it: what it took here, else what was planned"""
        own = [r["cut"] for r in shop["rows"] if r["ended"] == "finished" and not r.get("from") and r["cut"] > 0 and mark and r.get("mark") == mark][:RUNS]
        return _median(own) if own else j["facts"]["minutes"] * shop["factor"] if j["facts"] else None

    # ------------------------------------------------------------------ the list as it is now
    def day(self) -> dict:
        """{ok, version, jobs: [in their order, the finished ones last: {id, program, name, many, done, each: parts at a time, plate, goes: how often it still has to run, state: "to do" | "done" | "gone", running, first, by, minutes: one go, or
        null, setup: new | part | same, begins, ends: minutes from now, late: minutes, put, stay, out: tools, over: more tools than places, fresh: tools that nothing before it uses, side_of, note, of, facts, ask: its facts are
        missing or of an older program}], hand, saves: {changes, setups, minutes} against the order they were put in, better: the same for the quickest order against the person's own, or null, left: minutes, unknown: names without
        minutes, places: of the changer, 0: none, change, setup, next: minutes that were counted, assumed: which of these nobody has said, sure,
        load: minutes to put one tool into the changer, changer: {in: {place: tool}, moves: those of changer_plan() in jobs_order.py} or null, gone: minutes that the run which goes on has cut, hours: jobs_hours.py,
        ran: [{id: the job, start, end, ended, cut}]: the jobs' runs of the last day, the oldest first}"""
        shop, files = self._shop(), self._files()
        with self._lock:
            now = json.loads(json.dumps(self._now()))
            if self._count(now, shop["rows"], files):
                self._write(now)
            return self._answer(now, shop, files)

    def _answer(self, now: dict, shop: dict, files: dict) -> dict:
        jobs, at = now["jobs"], time.time()
        one = Shop(max(1, shop["places"]), fine(LOAD if shop["places"] else shop["change"]), fine(shop["setup"]))
        its, rows, todo = {}, {}, []
        for j in jobs:
            p = self._file(files, j["program"])
            it = self._of(p) if p else None
            facts, each = j["facts"], it["each"] if it else 1
            goes = max(0, math.ceil((j["many"] - j["done"]) / each))
            its[j["id"]] = {"p": p, "it": it, "goes": goes, "minutes": self._minutes(j, it["mark"], shop) if it else None, "seq": facts["order"] if facts else [], "each": each}
            if p and goes:
                todo.append(j)
        named = {_stem(j["program"]): j["id"] for j in jobs}

        # a run that goes on is what is cut now, whatever should have come before it
        run = next((j for j in todo if shop["now"] and _stem(shop["now"]["program"]) == _stem(j["program"])), None)

        def held_of(j):
            f, it = j["facts"], its[j["id"]]["it"]
            if not f:
                return f"? {j['id']}", (), ""
            # a piece that lies on another side, and a block of which not all is known, are like no other one: nobody is told that the set-up stays
            own = "" if f["size"] and f["zero"] and not f["guess"] and not (it and it["first"]) else f" | {j['id']}"
            return f["how"], tuple(round(v, 2) for v in f["size"]), f"{f['zero']} | {f['held']}{own}"
        stuff_of = lambda j: j["facts"]["material"].lower() if j["facts"] else ""  # noqa: E731
        for j in todo:
            q, (hold, size, zero) = its[j["id"]], held_of(j)
            seq, goes = q["seq"], q["goes"]
            turns = len(seq) * goes - (goes - 1 if seq and seq[0] == seq[-1] else 0) if len(seq) > 1 else 0
            takes = goes * (q["minutes"] or 0) + (goes - 1) * shop["next"] + (turns * shop["change"] if shop["places"] else 0)
            rows[j["id"]] = job_of(j["id"], seq, goes, one, takes=fine(takes), hold=hold, size=size, zero=zero, stuff=stuff_of(j), after=named.get(q["it"]["first"].lower(), 0) if q["it"]["first"] and j is not run else 0, by=fine(work_until(now["hours"], at, j["by"])) if j["by"] else None)
        # the tool in the spindle is the one that the machine says. How the last run was clamped, when it was one of these. The one that runs now is set up
        running = run["id"] if run else 0
        last = next((j for j in jobs if shop["rows"] and j["ran"] == shop["rows"][0]["id"]), None)
        there = sorted(shop["in"].values()) if shop["places"] else its[running]["seq"][:1] if run else [shop["tool"]] if shop["tool"] > 0 else []
        start = Before(frozenset(there), held_of(run or last) if run or last else None, stuff_of(run or last) if run or last else None)
        first = [j["id"] for j in sorted((j for j in todo if j["first"]), key=lambda j: -j["first"])]        # (said last: first of all)
        begun = max((j for j in todo if j["ran"] and j["done"]), key=lambda j: j["ran"], default={"id": 0})["id"]
        front = list(dict.fromkeys(i for i in (running, *(first or [begun])) if i))
        put_in = [j["id"] for j in todo]
        key = json.dumps([[j.id, sorted(j.tools), sorted(j.first), sorted(j.last), j.loads, j.takes, j.hold, j.size, j.zero, j.stuff, j.after] for j in rows.values()] + [j["by"] for j in todo] + [front, sorted(there), start.held, start.stuff, one.__dict__, now["hours"]])
        if self._order[0] != key:
            self._order = (key, *quickest([rows[i] for i in put_in], one, start, front))
        best, sure = self._order[1:]
        takes_ = lambda ids: walk([rows[i] for i in ids], one, start)  # noqa: E731
        order = self._by_hand(now, todo, rows) if now["hand"] else best
        w, plain, least = takes_(order), takes_([*([running] if running else []), *(i for i in put_in if i != running)]), takes_(best)
        less = lambda a, b: {"changes": a.loads - b.loads, "setups": a.setups - b.setups, "minutes": round((a.cost - b.cost) / 100, 1), "late": round((a.late - b.late) / 100)}  # noqa: E731
        used = [(i, its[i]["seq"], its[i]["goes"]) for i in order]
        tools, moves = changer_plan(used, one.places, shop["in"]) if one.places > 1 else (plan_tools(used, 1, there), [])
        steps = {s[0]: s for s in w.steps}
        gone_by = min(shop["now"]["cut"], its[running]["minutes"] or 0) if running else 0
        by_id, seen, out = {j["id"]: j for j in jobs}, set(), []
        done = [j["id"] for j in jobs if its[j["id"]]["p"] and not its[j["id"]]["goes"]]
        for i in done:
            seen |= set(its[i]["seq"])
        for i in [*order, *(j["id"] for j in jobs if not its[j["id"]]["p"]), *done]:
            j, q = by_id[i], its[i]
            p, it, facts = q["p"], q["it"], j["facts"]
            row = {"id": i, "program": p.name if p else j["program"], "name": Path(p.name if p else j["program"]).stem, "many": j["many"], "done": j["done"], "each": q["each"], "plate": bool(it and it["plate"]), "goes": q["goes"], "state": "gone" if not p else "to do" if q["goes"] else "done",
                   "running": i == running, "first": bool(j["first"]), "by": j["by"], "minutes": round(q["minutes"], 2) if q["minutes"] is not None else None, "side_of": it["first"] if it else "", "note": self._note(j, p, it, shop["open"]), "of": it["of"] if it else "",
                   "ask": bool(p) and (facts is None or j["of"] != it["of"]), "facts": {k: v for k, v in facts.items() if k != "order"} if facts else None}
            if i in steps:
                _i, kind, begins, ends, late = steps[i]
                row.update(setup=kind, begins=round(max(0, begins / 100 - gone_by), 1), ends=round(max(0, ends / 100 - gone_by), 1), late=round(late / 100, 1), fresh=[t for t in dict.fromkeys(q["seq"]) if t not in seen], **tools[i])
                seen |= set(q["seq"])
            out.append(row)
        better = less(w, least)
        return {"ok": True, "version": self.version, "jobs": out, "hand": now["hand"], "saves": less(plain, w), "better": better if now["hand"] and (w.late, w.cost) > (least.late, least.cost) else None, "left": round(max(0, w.time / 100 - gone_by), 1),
                "unknown": [Path(by_id[i]["program"]).stem for i in order if its[i]["minutes"] is None], "places": shop["places"], "change": round(shop["change"], 2), "setup": shop["setup"], "next": shop["next"], "assumed": shop["assumed"], "sure": sure,
                "load": LOAD, "changer": {"in": shop["in"], "moves": moves} if shop["places"] else None, "gone": round(gone_by, 2), "hours": now["hours"], "ran": self._ran(jobs, shop["rows"], at)}

    @staticmethod
    def _ran(jobs: list[dict], rows: list[dict], at: float) -> list[dict]:
        """What has really happened: the runs of the jobs' programs in the last day"""
        ids = {_stem(j["program"]): j["id"] for j in jobs}
        some = [r for r in rows[:200] if _stem(r["program"]) in ids and r["end"] > at - PAST][:60]
        return [{"id": ids[_stem(r["program"])], **{k: r[k] for k in ("start", "end", "ended", "cut")}} for r in reversed(some)]

    def _by_hand(self, now: dict, todo: list[dict], rows: dict) -> list[int]:
        """The person's own order. What came later goes to the end, a first side before its second one"""
        order = [i for i in now["order"] if i in rows]
        for j in todo:
            if j["id"] not in order:
                second = next((k for k, i in enumerate(order) if rows[i].after == j["id"]), len(order))
                order.insert(second, j["id"])
        return order

    def _note(self, j: dict, p: Path | None, it: dict | None, loaded: tuple = ("", "")) -> str:
        if p is None:
            return "It is not in the list of programs any more"
        if it["mark"] and loaded[1] and loaded[0] == _stem(p.name) and loaded[1] != it["mark"]:
            return "What is open is not this program as it is in the list of programs: that would be cut. Load it again, or save it"
        if it["mark"] and j["mark"] and it["mark"] != j["mark"]:
            return "It was made again since it was put here" if it["made"] else "Somebody has changed it since it was put here"
        if it["first"] and self._stale(p, it["first"]):
            return f"It was made for {it['first']} as that was before: make it again"
        return ""

    # ------------------------------------------------------------------ what somebody does
    def action(self, req: dict) -> dict:
        shop, files = self._shop(), self._files()
        with self._lock:
            now = json.loads(json.dumps(self._now()))
            counted = self._count(now, shop["rows"], files)
            ok, msg = self._act(now, req if isinstance(req, dict) else {}, shop, files)
            if ok or counted:
                self._write(now)
            return {**self._answer(now, shop, files), "ok": ok, "message": msg}

    def _act(self, now: dict, req: dict, shop: dict, files: dict) -> tuple[bool, str]:
        act, jobs = req.get("action"), now["jobs"]
        if act == "add":
            return self._add(now, req, shop, files)
        if act == "clear":
            if req.get("what") not in ("done", "all"):
                return False, "Clear what: the finished ones, or all?"
            left = [] if req["what"] == "all" else [j for j in jobs if j["done"] < j["many"]]
            now.update(jobs=left, order=[i for i in now["order"] if i in [j["id"] for j in left]], hand=now["hand"] and bool(left))
            return True, "The list is empty" if not left else "The finished ones are off the list"
        if act == "quickest":
            now.update(hand=False, order=[])
            return True, "In the order that takes the least time"
        if act == "hours":
            hours, wrong = read_hours(req)
            if wrong:
                return False, wrong
            now["hours"] = hours
            return True, ""
        if act == "instead":
            return self._instead(now, req, shop, files)
        j = next((j for j in jobs if j["id"] == req.get("id")), None)
        if j is None:
            return False, "That job is not on the list any more"
        name = Path(j["program"]).stem
        if act == "many":
            if not _whole(req.get("many"), 1, PARTS):
                return False, "How many are wanted: a whole number from 1 on"
            # the other sides of a part are wanted as often as it is
            also = [q for q in jobs if q is not j and q["many"] == j["many"] and (p := self._file(files, q["program"])) and self._of(p)["first"].lower() == name.lower()]
            for q in (j, *also):
                q["many"] = req["many"]
            return True, ""
        if act == "done":
            if not _whole(req.get("by"), -PARTS, PARTS):
                return False, "How many are done: a whole number"
            j["done"] = max(0, min(10 * PARTS, j["done"] + req["by"]))
            return True, ""
        if act == "drop":
            jobs.remove(j)
            now["order"] = [i for i in now["order"] if i != j["id"]]
            now["hand"] = now["hand"] and bool(jobs)
            return True, f"{name} is off the list"
        if act == "first":
            j["first"] = max([0, *(q["first"] for q in jobs)]) + 1 if req.get("on") is True else 0
            if j["first"] and now["hand"]:             # in an order of one's own it goes to the front there
                front = self._with_first(j, jobs, files)
                now["order"] = [*front, *(i for i in self._shown(now, shop, files) if i not in front)]
            return True, ""
        if act == "by":
            if req.get("at") is not None and not _number(req["at"], 0, 1e11):
                return False, "By when: a time of today"
            j["by"] = int(req["at"]) if req.get("at") is not None else None
            return True, ""
        if act == "move":
            order, before = [i for i in self._shown(now, shop, files) if i != j["id"]], req.get("before")
            if before is not None and before not in order:
                return False, "The list has changed meanwhile: try it again"
            order.insert(order.index(before) if before is not None else len(order), j["id"])
            now.update(hand=True, order=order)
            # one that was to come first and has something in front of it now: that is over
            at = 0
            for i in order:
                q = next(q for q in jobs if q["id"] == i)
                if not q["first"]:
                    break
                at += 1
            for q in jobs:
                q["first"] = q["first"] if q["id"] in order[:at] else 0
            return True, ""
        if act == "seen":
            p = self._file(files, j["program"])
            if p is None:
                return False, f"{name} is not in the list of programs any more"
            j["program"], j["mark"] = p.name, self._of(p)["mark"]
            return True, ""
        if act == "facts":
            p, facts = self._file(files, j["program"]), read_facts(req.get("facts"))
            if p is None or facts is None or req.get("of") != self._of(p)["of"]:
                return False, "That is not about the program as it is now"
            j["of"], j["facts"] = req["of"], facts
            return True, ""
        return False, f"unknown action '{act}'"

    def _with_first(self, j: dict, jobs: list[dict], files: dict) -> list[int]:
        """The job, and before it the side of its part that is cut first, where that is on the list and not done"""
        out = [j]
        while (p := self._file(files, out[0]["program"])) and (name := self._of(p)["first"].lower()):
            q = next((q for q in jobs if _stem(q["program"]) == name and q["done"] < q["many"]), None)
            if q is None or q in out:
                break
            out.insert(0, q)
        return [q["id"] for q in out]

    def _shown(self, now: dict, shop: dict, files: dict) -> list[int]:
        """The order that the pages show"""
        return [r["id"] for r in self._answer(now, shop, files)["jobs"] if r["state"] == "to do"]

    def _add(self, now: dict, req: dict, shop: dict, files: dict) -> tuple[bool, str]:
        jobs, name = now["jobs"], str(req.get("name") or "")
        p = next((q for some in files.values() for q in some if q.name == name), None)
        if p is None:
            return False, f"{name} is not in the list of programs"
        many, each = req.get("many"), self._of(p)["each"]
        if many is not None and not _whole(many, 1, PARTS):
            return False, "How many are wanted: a whole number from 1 on"
        sides, new = [p, *self._sides(files, p)] if req.get("alone") is not True else [p], []
        there = {_stem(j["program"]): j for j in jobs}
        own = there.get(p.stem.lower())
        many = many or each
        if len(jobs) + len([q for q in sides if q.stem.lower() not in there]) > MOST:
            return False, f"There are {MOST} jobs at the most"
        upto = max((r["id"] for r in shop["rows"] if r["ended"] == "finished"), default=0)
        for q in sides:
            j = there.get(q.stem.lower())
            if j:
                j["many"] = min(PARTS, max(j["many"], j["done"]) + many) if own else j["many"]
                continue
            jobs.append({"id": now["next"], "program": q.name, "mark": self._of(q)["mark"], "many": many, "done": 0, "counted": upto, "ran": 0, "first": 0, "by": None, "of": "", "facts": None})
            now["next"] += 1
            new.append(q.stem)
        if own:
            return True, f"{p.stem}: {own['many']} wanted now"
        return True, f"{p.stem} is on the list" + (f", with {' and '.join(new[1:])} for its other side{'s' if len(new) > 2 else ''}" if len(new) > 1 else "")

    def _instead(self, now: dict, req: dict, shop: dict, files: dict) -> tuple[bool, str]:
        """One program that cuts parts of several jobs: they are wanted by so many less, and it is wanted once. It takes over their place, and by when they are wanted"""
        jobs, of, stem = now["jobs"], req.get("of"), _stem(req.get("name") or "")
        by_id = {j["id"]: j for j in jobs}
        if not isinstance(of, list) or not of or not all(isinstance(q, list) and len(q) == 2 and _whole(q[0], 1, 10 ** 9) and _whole(q[1], 1, PARTS) for q in of) or len({i for i, _n in of}) < len(of):
            return False, "Which jobs it takes the place of did not arrive"
        if any(i not in by_id or n > by_id[i]["many"] - by_id[i]["done"] for i, n in of):
            return False, "The list has changed meanwhile: try it again"
        some = [by_id[i] for i, _n in of]
        if any(_stem(j["program"]) == stem for j in some):
            return False, "A job can't take its own place"
        order = self._shown(now, shop, files) if now["hand"] else []
        ok, msg = self._add(now, {"name": req.get("name"), "alone": True}, shop, files)
        if not ok:
            return ok, msg
        new = next(j for j in jobs if _stem(j["program"]) == stem)
        new["by"] = min((j["by"] for j in (*some, new) if j["by"]), default=None)
        new["first"] = max(j["first"] for j in (*some, new))
        if order and new["id"] not in order:
            order.insert(min((order.index(j["id"]) for j in some if j["id"] in order), default=len(order)), new["id"])
        said = []
        for i, n in of:
            j = by_id[i]
            said.append(f"{n} {Path(j['program']).stem}")
            j["many"] -= n
            if not j["many"]:
                jobs.remove(j)
        left = [j["id"] for j in jobs]
        now["order"] = [i for i in order if i in left]
        return True, f"{Path(new['program']).stem} is on the list for {' and '.join(said)}"
