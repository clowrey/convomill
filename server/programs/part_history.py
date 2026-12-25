"""The states of a part: whatever was made or changed stays, one entry in the program list instead of a row of numbered names.

  GET  /api/history?name=          a program's states, the newest first: {on, name, file, now: the id of the state that is in the list now, states, gone: how many were let go,
                                   room: {used, most}, waits: what is set up and not made yet, copies: [{name, file}]: numbered ones of the same part}. Without name: the open one. &pics=1: with the pictures
  GET  /api/history/state?name=&id=   what one state is made of: {script, setup, spec, cam, cuts, notes, material, units, block, hand}; &look=1: and its moves, as /api/catalog/preview gives them
  POST /api/history {"action": ...}
       facts     name, id, what: [words], minutes, tools: [[number, words]], pic: a small JPEG as a data URL: what a page has worked out about a state. Only what is not known yet is kept
       waiting   name, set: {...} or null: what somebody has set up for this part and not made yet; save: true: they pressed Save, so that is how it is to be found again
       back      name, id: that state is the program again. It is a new state itself, and what was there stays one
       keep      name, id, called: it gets a name and a lock | let  name, id: the lock comes off (the name stays)
       copy      name, id, as: a new part that begins with that state
       together  name, with: [file names]: these numbered copies become states of this part. Their files go to .deleted, as with Delete

how it came to be: first (opened here for the first time), made, hand (saved by hand), back, copy, copied (a numbered one put together), found (changed outside), side (only its block or its Python),
ran (changes that were in no file when it ran).

A state is every file of the program as it was: the program, its .cad.json, its drawing, its arguments. They are kept beside the programs in .history:
  parts/NAME.json   {"name", "states": [...], "now": the id of the one in the program list, "gone", "waits"}
  files/ab/...      each file once, packed (zlib), under the hash of what is in it: a big drawing that ten states share is there once
Two limits: MOST states of one part and ROOM bytes in all. The oldest that are not locked go first, never the one that is in the program list now, never a locked
one; how many went is kept and said. What ran on the machine locks itself.

What it does to the programs: "back" and "copy" write files, "together" moves the copies, all three because somebody pressed. Everything else here only reads them.
The names that LinuxCNC sees stay as they are.
"""
from __future__ import annotations

import base64
import contextlib
import hashlib
import json
import os
import re
import sys
import threading
import time
import urllib.parse
import zlib
from pathlib import Path

from console_core import program_mark

try:
    import fcntl
except ImportError:                 # not on every system: then only one console writes
    fcntl = None

MOST = 60                   # states of one part that are not locked
ROOM = 300_000_000          # bytes, packed, of all parts together
PIC = 40_000                # bytes of a picture
WAITS = 200_000             # of what is set up and not made yet
PROGRAMS = (".dp", ".ngc", ".nc", ".tap")
SIDE = ".cad.json"
NAME = re.compile(r"[A-Za-z0-9_-]{1,40}")


def _words(v, most: int) -> str:
    return re.sub(r"[\x00-\x1f\x7f]+", " ", v).strip()[:most] if isinstance(v, str) else ""


def _number(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and 0 <= v < 1e7


def _sha(body: bytes) -> str:
    return hashlib.sha256(body).hexdigest()[:32]


def named(body: bytes, stem: str) -> bytes:
    """A .cad.json that speaks of this program: its own name in it, and that of the choices it was made with, where that one was the program's."""
    try:
        raw = json.loads(body)
    except ValueError:
        return body
    if not isinstance(raw, dict):
        return body
    was, cam = str(raw.get("name") or ""), raw.get("part_cam")
    if was == stem:
        return body
    raw["name"] = stem
    if isinstance(cam, dict) and str(cam.get("name") or "").lower() == was.lower():
        cam["name"] = stem
    return json.dumps(raw, indent=1).encode("utf-8")


def empty() -> dict:
    return {"name": "", "states": [], "now": 0, "gone": 0, "waits": None}


def current(part: dict) -> dict | None:
    """The state that was last put into the program list"""
    return next((s for s in part["states"] if s["id"] == part["now"]), part["states"][-1] if part["states"] else None)


def ending_of(name: str, stem: str) -> str:
    return name[len(stem):].lower()


class PartHistory:
    """folder: .history beside the programs; None: nothing is kept (then all is as it was without states)."""

    def __init__(self, folder: Path | None = None, room: int = ROOM, most: int = MOST):
        self.folder, self.room, self.most = Path(folder) if folder else None, room, most
        self.version = 0                    # goes up when there is something new to see
        self._lock = threading.RLock()
        self._deep = 0
        self._told = False
        self._threads: list[threading.Thread] = []
        self._read: dict[str, tuple] = {}   # part -> (the file's stamp, what is in it)

    @property
    def on(self) -> bool:
        return self.folder is not None

    # ------------------------------------------------------------------ files
    def _trouble(self, e: Exception) -> None:
        if not self._told:
            self._told = True
            print(f"[history] not kept: {e}", file=sys.stderr)

    @contextlib.contextmanager
    def _held(self):
        """One change at a time, also when two consoles share the programs."""
        with self._lock:
            self._deep += 1
            lock = None
            try:
                if self._deep == 1 and fcntl:
                    self.folder.mkdir(parents=True, exist_ok=True)
                    lock = open(self.folder / ".lock", "w")
                    for _ in range(50):
                        try:
                            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                            break
                        except OSError:
                            time.sleep(0.02)
                yield
            finally:
                self._deep -= 1
                if lock is not None:
                    lock.close()

    def _part_file(self, stem: str) -> Path:
        name = urllib.parse.quote(stem.lower(), safe=" ()+,=@")
        return self.folder / "parts" / f"{name if len(name) <= 150 else name[:100] + _sha(stem.lower().encode())}.json"

    def _blob(self, sha: str) -> Path:
        return self.folder / "files" / sha[:2] / sha

    @staticmethod
    def _write(path: Path, body: bytes) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        new = path.with_name(f"{path.name}.{os.getpid()}.new")
        with open(new, "wb") as fh:
            fh.write(body)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(new, path)

    def _load(self, path: Path) -> dict:
        try:
            st = path.stat()
        except OSError:
            return empty()
        key = (st.st_mtime_ns, st.st_size, st.st_ino)
        had = self._read.get(path.name)
        if had is None or had[0] != key:
            text = path.read_text(encoding="utf-8")
            try:
                got = json.loads(text)
                states = [s for s in got["states"] if isinstance(s, dict) and isinstance(s.get("id"), int) and isinstance(s.get("files"), dict)]
            except (ValueError, KeyError, TypeError):
                # (never written over: somebody may still get something out of it)
                os.replace(path, path.with_name(f"{path.name}.unreadable-{int(time.time())}"))
                return empty()
            text = json.dumps({"name": str(got.get("name") or ""), "states": states, "now": int(got.get("now") or 0), "gone": int(got.get("gone") or 0), "waits": got.get("waits") if isinstance(got.get("waits"), dict) else None})
            had = self._read[path.name] = (key, text)
        return json.loads(had[1])           # (a copy: who asks may change it)

    def part(self, stem: str) -> dict:
        """{name, states: the oldest first, gone, waits}"""
        return self._load(self._part_file(stem)) if self.on and stem else empty()

    def _save(self, stem: str, part: dict) -> None:
        self._write(self._part_file(stem), json.dumps(part, separators=(",", ":")).encode("utf-8"))
        self.version += 1

    def _keep_file(self, body: bytes) -> list:
        """[hash, bytes it takes here]"""
        sha = _sha(body)
        path = self._blob(sha)
        if not path.is_file():
            self._write(path, zlib.compress(body, 6 if len(body) < 2_000_000 else 1))
        return [sha, path.stat().st_size]

    def body(self, sha: str) -> bytes:
        got = zlib.decompress(self._blob(sha).read_bytes())
        if _sha(got) != sha:
            raise OSError("a file of this state is damaged")
        return got

    def files(self, state: dict) -> dict[str, bytes]:
        """{ending: the bytes} of a state. OSError or zlib.error: one of them is gone or damaged."""
        return {end: self.body(q[0]) for end, q in state["files"].items()}

    # ------------------------------------------------------------------ states
    @staticmethod
    def _split(stem: str, family) -> dict[str, bytes]:
        return {ending_of(p.name, stem): body for p, body in family}

    @staticmethod
    def _same(state: dict, files: dict[str, bytes]) -> bool:
        return {e: q[0] for e, q in state["files"].items()} == {e: _sha(b) for e, b in files.items()}

    def now(self, stem: str, family) -> int:
        """The id of the state that is just what the program's files are; 0: none"""
        files, part = self._split(stem, family), self.part(stem)
        return next((s["id"] for s in [current(part), *reversed(part["states"])] if s and self._same(s, files)), 0)

    def _new(self, part: dict, stem: str, files: dict[str, bytes], how: str, at: float | None = None, **more) -> dict:
        kind = next((e for e in PROGRAMS if e in files), "")
        ids = {s["id"] for s in part["states"]}
        when = time.time() if at is None else at
        new = int(when * 1000)
        if at is None and ids:              # (a clock that was set back does not change the order)
            new = max(new, max(ids) + 1)
        while new in ids:
            new += 1
        state = {"id": new, "at": round(when, 3), "how": how, "file": f"{stem}{kind}",
                 "mark": program_mark(files[kind].decode("utf-8", "replace"), kind == ".dp")[:16] if kind else "",
                 "files": {end: self._keep_file(body) for end, body in files.items()}, **{k: v for k, v in more.items() if v}}
        part["states"].append(state)
        part["states"].sort(key=lambda s: s["id"])
        return state

    def keep(self, stem: str, family, how: str, again: bool = False, **more) -> dict | None:
        """The program as it is now becomes a state, unless the last one that was in the list is just that (again: also then). None: it could not be kept: nothing may be written over it"""
        files = self._split(stem, family) if self.on else {}
        if not any(e in files for e in PROGRAMS):
            return None
        try:
            with self._held():
                part = self.part(stem)
                last = current(part)
                if last is not None and not again and self._same(last, files):
                    return last
                if how in ("found", "first"):
                    known = next((s for s in reversed(part["states"]) if self._same(s, files)), None)
                    if known is not None:           # (somebody put an earlier one back by hand, or two programs share the name)
                        part["now"] = known["id"]
                        self._save(stem, part)
                        return known
                    if last is not None and {e: q[0] for e, q in last["files"].items() if e in PROGRAMS} == {e: _sha(b) for e, b in files.items() if e in PROGRAMS}:
                        how = "side"
                part["name"] = stem
                state = self._new(part, stem, files, how, **more)
                if last is not None:                # (what a page finds the changes from)
                    state["after"] = last["id"]
                part["now"] = state["id"]
                self._clean(stem, part)
                self._save(stem, part)
                return state
        except Exception as e:  # noqa: BLE001  (a full disk must not stop what somebody makes)
            self._trouble(e)
            return None

    def later(self, fn) -> None:
        """Not in the console's tick: a slow disk would hold it up. Where there are no threads, at once."""
        t = threading.Thread(target=fn, name="dp-web-history", daemon=True)
        try:
            t.start()
        except RuntimeError:
            fn()
            return
        self._threads = [q for q in self._threads if q.is_alive()] + [t]

    def wait(self) -> None:
        for t in self._threads:
            t.join(10)

    def ran(self, stem: str, family, text: str, dp: bool, sim: bool, at: float | None = None) -> None:
        """This text began to run on the machine: its state is locked. Changes that are in no file are a state of their own."""
        files = self._split(stem, family)
        kind = next((e for e in PROGRAMS if e in files), "")
        if not self.on or not kind or not text.strip():
            return
        mark, when = program_mark(text, dp)[:16], time.time() if at is None else at
        try:
            with self._held():
                part = self.part(stem)
                # (what is in the list now comes before an older one that cuts the same)
                state = next((s for s in reversed(part["states"]) if s["mark"] == mark and self._same(s, files)), None) or next((s for s in reversed(part["states"]) if s["mark"] == mark), None)
                if state is None:
                    if program_mark(files[kind].decode("utf-8", "replace"), kind == ".dp")[:16] != mark:
                        files = {**{e: b for e, b in files.items() if e not in PROGRAMS}, ".dp" if dp else kind: text.encode("utf-8")}
                    part["name"] = stem
                    state = self._new(part, stem, files, "ran")
                # (once it was cut in metal, a run on a simulator says nothing new)
                state.update({"ran": when, "lock": True, "sim": bool(sim and not (state.get("ran") and not state.get("sim")))})
                self._clean(stem, part)
                self._save(stem, part)
        except Exception as e:  # noqa: BLE001
            self._trouble(e)

    # ------------------------------------------------------------------ room
    def _all(self) -> dict[str, dict]:
        folder = self.folder / "parts"
        out = {}
        for p in sorted(folder.glob("*.json")) if folder.is_dir() else []:
            try:
                out[p.name] = self._load(p)
            except OSError:
                pass
        return out

    @staticmethod
    def _uses(states) -> dict[str, int]:
        out: dict[str, int] = {}
        for s in states:
            for sha, size in s["files"].values():
                out[sha] = size
            if s.get("pic"):
                out[s["pic"][0]] = s["pic"][1]
        return out

    def used(self) -> int:
        return sum(self._uses(s for part in self._all().values() for s in part["states"]).values())

    def _clean(self, stem: str, part: dict) -> None:
        """Lets go what is too much, the oldest first. part: the one that is about to be written; the others are written here."""
        mine = self._part_file(stem).name
        every = {**self._all(), mine: part}
        free = lambda q: [s for s in q["states"] if not s.get("lock") and s is not current(q)]         # noqa: E731
        gone, changed = [], set()

        def drop(name, s):
            every[name]["states"] = [t for t in every[name]["states"] if t is not s]
            every[name]["gone"] += 1
            gone.append(s)
            changed.add(name)
        for s in free(part)[:max(0, len(free(part)) - self.most + 1)]:
            drop(mine, s)
        uses = self._uses(s for q in every.values() for s in q["states"])
        total = sum(uses.values())
        if total > self.room:
            count: dict[str, int] = {}
            for q in every.values():
                for s in q["states"]:
                    for sha in self._uses([s]):
                        count[sha] = count.get(sha, 0) + 1
            for at, name, s in sorted(((s["at"], name, s) for name, q in every.items() for s in free(q)), key=lambda t: t[:2]):
                if total <= self.room:
                    break
                drop(name, s)
                for sha, size in self._uses([s]).items():
                    count[sha] -= 1
                    if not count[sha]:
                        total -= size
        for name in changed - {mine}:
            self._write(self.folder / "parts" / name, json.dumps(every[name], separators=(",", ":")).encode("utf-8"))
        still = self._uses(s for q in every.values() for s in q["states"])
        for sha in set(self._uses(gone)) - set(still):
            self._blob(sha).unlink(missing_ok=True)

    # ------------------------------------------------------------------ what a page asks for
    def view(self, stem: str, now: int, pics: bool = False) -> dict:
        part = self.part(stem)
        keys = ("id", "at", "how", "file", "mark", "ran", "sim", "lock", "called", "of", "from", "after", "what", "minutes", "tools")

        def pic(s):
            try:
                return {"pic": "data:image/jpeg;base64," + base64.b64encode(self.body(s["pic"][0])).decode()} if pics and s.get("pic") else {}
            except (OSError, zlib.error):
                return {}
        return {"now": now, "states": [{**{k: s[k] for k in keys if k in s}, "seen": bool(s.get("pic")), **pic(s)} for s in reversed(part["states"])], "gone": part["gone"], "waits": part["waits"] if (part["waits"] or {}).get("set") else None,
                "room": {"used": self.used(), "most": self.room} if pics else None}

    def state(self, stem: str, sid) -> dict | None:
        return next((s for s in self.part(stem)["states"] if s["id"] == sid), None)

    def _change(self, stem: str, sid, fn) -> bool:
        with self._held():
            part = self.part(stem)
            state = next((s for s in part["states"] if s["id"] == sid), None)
            if state is None:
                return False
            if fn(state) is not False:
                self._save(stem, part)
            return True

    def facts(self, stem: str, sid, req: dict) -> bool:
        """What a page has worked out about a state: only what is not there yet."""
        what = [_words(x, 160) for x in req["what"][:12]] if isinstance(req.get("what"), list) else None
        tools = [[t[0], _words(t[1], 80)] for t in req["tools"][:80] if isinstance(t, list) and len(t) == 2 and isinstance(t[0], int)] if isinstance(req.get("tools"), list) else None
        pic = None
        m = re.fullmatch(r"data:image/jpeg;base64,([A-Za-z0-9+/=]+)", req["pic"]) if isinstance(req.get("pic"), str) and len(req["pic"]) < 2 * PIC else None
        if m:
            with contextlib.suppress(ValueError):
                body = base64.b64decode(m.group(1), validate=True)
                pic = body if body[:3] == b"\xff\xd8\xff" and len(body) <= PIC else None

        def put(s):
            was = json.dumps(s)
            if what is not None and "what" not in s:
                s["what"] = [x for x in what if x]
            if _number(req.get("minutes")) and "minutes" not in s:
                s["minutes"] = round(float(req["minutes"]), 3)
            if tools is not None and "tools" not in s:
                s["tools"] = tools
            if pic and not s.get("pic"):
                s["pic"] = self._keep_file(pic)
            return json.dumps(s) != was
        return self._change(stem, sid, put)

    def lock(self, stem: str, sid, on: bool, called: str | None = None) -> bool:
        def put(s):
            s["lock"] = on
            if called is not None:
                s["called"] = _words(called, 80)
        return self._change(stem, sid, put)

    # ------------------------------------------------------------------ what is set up and not made yet
    def wait_for(self, stem: str, some, save: bool = False) -> tuple[bool, str]:
        """It is kept as it is typed, so nothing is lost with the page. "saved" is how it was when somebody pressed Save, "saved_at" since when: what differs from that is not saved"""
        if some is not None and (not isinstance(some, dict) or len(json.dumps(some)) > WAITS):
            return False, "That is too much to be kept until it is made"
        with self._held():
            part = self.part(stem)
            was = part["waits"] or {}
            kept = (some or None) if save else was.get("saved")
            if was.get("set") == (some or None) and was.get("saved") == kept:
                return True, ""
            part["name"] = part["name"] or stem
            at = round(time.time(), 3)
            since = self._saved_at(was) if was.get("saved") == kept else at
            part["waits"] = {"at": at, "set": some or None, **({"saved": kept, "saved_at": since} if kept else {})} if some or kept else None
            self._save(stem, part)
        return True, ""

    @staticmethod
    def _saved_at(waits: dict | None) -> float:
        """0: nothing of it is saved, or nobody knows when: from before the day was written down, and typed on since"""
        waits = waits or {}
        if not waits.get("saved"):
            return 0
        at = waits.get("saved_at") or (waits.get("at") if waits.get("set") == waits["saved"] else 0)
        return at if isinstance(at, (int, float)) else 0

    def saved_at(self, stem: str) -> float:
        """When Save was pressed for something that is set up and not made yet, and it was another thing than before: seconds since 1970, or 0"""
        return self._saved_at(self.part(stem)["waits"])

    def made(self, stem: str, was: dict, now: dict) -> None:
        """The program was made: what waited is in it. Only another number of parts waits on, when it was something else that was made. was, now: the .cad.json"""
        if not self.on:
            return
        try:
            many = lambda raw: (raw.get("part_cam") or {}).get("copies") if isinstance(raw.get("part_cam"), dict) else None      # noqa: E731
            waits = (self.part(stem)["waits"] or {}).get("set") or {}
            self.wait_for(stem, {"copies": waits["copies"]} if waits.get("copies") and many(was) == many(now) else None, save=True)
        except Exception as e:  # noqa: BLE001
            self._trouble(e)

    # ------------------------------------------------------------------ one part out of another, and several into one
    def join(self, stem: str, copy: str, family, at: float) -> dict:
        """The states of a numbered copy become this part's. Raises when they can't all be kept."""
        with self._held():
            files = self._split(copy, family)
            theirs, part = self.part(copy), self.part(stem)
            had = {s["id"] for s in part["states"]}
            if not theirs["states"] or not self._same(theirs["states"][-1], files):
                self._new(theirs, copy, files, "copied", at)
            for s in theirs["states"]:
                while s["id"] in had:
                    s["id"] += 1
                had.add(s["id"])
                part["states"].append({**s, "of": s.get("of") or copy})
            last = part["states"][-1]["id"]
            part["now"] = part["now"] or (current({**part, "states": part["states"][:-len(theirs["states"])]}) or {"id": 0})["id"]
            part["states"].sort(key=lambda s: s["id"])
            part["gone"] += theirs["gone"]
            part["name"] = part["name"] or stem
            self._save(stem, part)
            self._part_file(copy).unlink(missing_ok=True)
            return next(s for s in part["states"] if s["id"] == last)


def numbered(items: list[dict]) -> dict[str, list[str]]:
    """Which programs are copies of which one: {the one they belong to: [their names]}, each a stem. items: [{stem, drawing: 'step box.step', '' when there is none, based: the program it
    was made from with other sizes, up: which way the drawing lies and which of its bodies, other_side, example}]. Only what is surely the same part: made from the same drawing lying
    the same way, or one from the other. A name that only looks like it (BRACKET_2 that somebody typed) is left alone."""
    by = {q["stem"].lower(): q for q in items}
    ends = {}                               # NAME_2 -> NAME
    for q in items:
        m = re.fullmatch(r"(.+?)_([2-9]|[1-9]\d)", q["stem"])
        if m and not q.get("other_side") and not q.get("example"):
            ends[q["stem"].lower()] = m.group(1).lower()

    def like(a, b):
        return bool(a["drawing"]) and a["drawing"].lower() == b["drawing"].lower() and a.get("up", "") == b.get("up", "")
    out: dict[str, list[str]] = {}
    for low, head in ends.items():
        q = by[low]
        # (the end takes the place of the last letters where names are short: BEARING_ and BEARIN_2)
        near = [p for name, p in by.items() if name not in ends and not p.get("other_side") and not p.get("example") and (name == head or (name.startswith(head) and len(name) - len(head) <= 3))]
        near.sort(key=lambda p: (p["stem"].lower() != head, p["stem"]))
        first = next((p for p in near if like(p, q) or q["based"].lower() == p["stem"].lower()), None)
        if first is None:                   # (one that was made from another numbered one)
            seen, at = {low}, by.get(q["based"].lower())
            while at is not None and at["stem"].lower() not in seen:
                seen.add(at["stem"].lower())
                if at in near:
                    first = at
                    break
                at = by.get(at["based"].lower())
        if first is None:                   # the first one is gone: the lowest number of them takes its place
            same = sorted((p for name, p in by.items() if ends.get(name) == head and like(p, q)), key=lambda p: (len(p["stem"]), p["stem"]))
            first = same[0] if len(same) > 1 else None
        if first is not None and first is not q:
            out.setdefault(first["stem"], []).append(q["stem"])
    return {k: sorted(v, key=lambda n: (len(n), n)) for k, v in out.items()}
