"""The states of a part (part_history.py), from the console's side: when one is kept, and what a page asks for (the requests are said there).

A state is kept when a program is opened (as it was found), made, changed by hand or taken back, and always before something is written over it. Examples are left alone: they
never change. Without a folder (a test, a service that has none) nothing is kept, and nothing here changes how the console works.
"""
from __future__ import annotations

import shutil
import tempfile
import time
import zlib
from pathlib import Path

import switches
from part_history import NAME, PROGRAMS, SIDE, PartHistory, named, numbered


class PartStates:
    def __init__(self, web):
        self.web = web
        self.kept = PartHistory()

    def open(self, folder: Path, **limits) -> None:
        self.kept = PartHistory(folder, **limits)

    @property
    def on(self) -> bool:
        return self.kept.on

    @property
    def version(self) -> int:
        return self.kept.version

    # ------------------------------------------------------------------ when
    def before(self, p: Path | None) -> bool:
        """Something is about to be written over this program. True: it is a state, so nothing gets lost"""
        return bool(self.on and p is not None and self.kept.keep(p.stem, self.web._family(p), "found") is not None)

    def after(self, p: Path | None, how: str, **more) -> dict | None:
        """This program was just made or changed"""
        return self.kept.keep(p.stem, self.web._family(p), how, **more) if self.on and p is not None else None

    def opened(self, p: Path) -> None:
        if self.on and not self.web._file_origin(p).get("example"):
            self.kept.keep(p.stem, self.web._family(p), "found" if self.kept.part(p.stem)["states"] else "first")

    def deleted(self, p: Path) -> None:
        """It goes out of the list. Its states stay; what was set up for it does not wait any more"""
        if self.before(p) and self.kept.part(p.stem)["waits"]:
            self.kept.wait_for(p.stem, None, save=True)

    def ran(self, info: dict) -> None:
        """The loaded program begins to run. What runs may have changes that are in no file."""
        p = self.web._catalog_file(self.web._file_title(info)) if self.on else None
        if p is None or self.web._file_origin(p).get("example"):
            return
        text, dp, sim, at = str(info.get("source_text") or ""), bool(info.get("is_dp")), self.web.runs.sim, time.time()
        self.kept.later(lambda: self.kept.ran(p.stem, self.web._family(p), text, dp, sim, at))

    def put_back(self, p: Path, sid) -> str:
        """The files of a state in the place of the program's; "" or what is wrong. The program as it is now has to be a state already"""
        state = self.kept.state(p.stem, sid)
        if state is None:
            return "That state is not there any more"
        try:
            files = self.kept.files(state)
        except (OSError, zlib.error):
            return "The files of that state can't be read"
        self._write(p.parent, p.stem, files, {end: q for q, _ in self.web._family(p) for end in (q.name[len(p.stem):].lower(),)})
        return ""

    def _write(self, folder: Path, stem: str, files: dict[str, bytes], there: dict[str, Path] | None = None) -> Path:
        """-> the program. The program itself comes last: with a part whose files are all there"""
        there, program = there or {}, None
        for end in sorted(files, key=lambda e: e in PROGRAMS):
            to = there.get(end) or folder / f"{stem}{end}"
            self.web._put(to, named(files[end], stem) if end == SIDE else files[end])
            program = to if end in PROGRAMS else program
        for end, q in there.items():
            if end not in files:
                q.unlink(missing_ok=True)
        return program

    # ------------------------------------------------------------------ what a page asks for
    def _which(self, name: str) -> Path | None:
        return self.web._catalog_file(name or self.web._file_title(self.web.backend.program_info()))

    def copies(self) -> dict[str, list[Path]]:
        """Numbered programs that are surely the same part: {stem: [their files]}"""
        items, by = [], {}
        for p in self.web.backend.list_catalog():
            o = self.web._file_origin(p)
            by[p.stem] = p
            drawing = next((f"{k} {o[k]}" for k in ("step", "dxf", "svg") if o.get(k)), "")
            items.append({"stem": p.stem, "drawing": drawing, "up": f"{o.get('up', '')} {o.get('body', 1)}", "based": "" if o["other_side"] else o["based"], "other_side": o["other_side"], "example": o["example"]})
        return {k: [by[n] for n in v] for k, v in numbered(items).items()} if self.on else {}

    def listed(self, stem: str) -> dict:
        """What the program list says of one: how many states it has, and that something waits"""
        part = self.kept.part(stem)
        return {"states": len(part["states"]), "waits": bool((part["waits"] or {}).get("set"))}

    def view(self, name: str = "", pics: bool = False, waits: bool = False) -> dict:
        """waits: only what is not made yet, which a page asks for often"""
        with self.web._lock:
            p = self._which(name)
            if waits:
                return {"on": self.on, "waits": self.kept.part(p.stem)["waits"] if p is not None else None}
            if not self.on or p is None:
                return {"on": self.on, "name": "", "file": "", "now": 0, "states": [], "gone": 0, "waits": None, "copies": [], "room": None}
            family = self.web._family(p)
            if not self.web._file_origin(p).get("example") and self.kept.part(p.stem)["states"]:
                self.kept.keep(p.stem, family, "found")             # (changed on the disk, or its block: that is a state too)
            copies = [q for some in ([v for k, v in self.copies().items() if k == p.stem] if pics else []) for q in some]
            return {"on": True, "name": p.stem, "file": p.name, "copies": [{"name": q.stem, "file": q.name} for q in copies], **self.kept.view(p.stem, self.kept.now(p.stem, family), pics)}

    def state(self, name: str, sid, look: bool = False) -> dict:
        """What a state is made of; look: with its moves"""
        with self.web._lock:
            p = self._which(name)
            state = self.kept.state(p.stem, sid) if p is not None else None
        if state is None:
            return {"ok": False, "error": "That state is not there any more"}
        try:
            files = self.kept.files(state)
        except (OSError, zlib.error):
            return {"ok": False, "error": "The files of that state can't be read"}
        out = {"ok": True, "id": sid, **self.web.state_core(files.get(SIDE, b"")), "kind": "dp" if ".dp" in files else "ngc",
               "hand": self._hand(files),
               "drawing": next((q[0][:16] for end, q in state["files"].items() if end.startswith(".cad.") and end != SIDE), "")}
        if look:
            folder = Path(tempfile.mkdtemp(prefix="dpweb-state-"))
            try:
                program = self._write(folder, p.stem, files)
                out["look"] = self.web.preview_file(program)
            finally:
                shutil.rmtree(folder, ignore_errors=True)
        return out

    def _hand(self, files: dict[str, bytes]) -> bool:
        """Its program is not the one that was made for its part"""
        folder = Path(tempfile.mkdtemp(prefix="dpweb-state-"))
        try:
            return self.web._hand_edited(self._write(folder, "P", {e: b for e, b in files.items() if e in PROGRAMS or e == SIDE}))
        finally:
            shutil.rmtree(folder, ignore_errors=True)

    # ------------------------------------------------------------------ what somebody does
    def action(self, req: dict) -> dict:
        act, sid = str(req.get("action") or ""), req.get("id")
        if not self.on:
            return {"ok": False, "message": "Earlier states are not kept here"}
        with self.web._lock:
            p = self._which(str(req.get("name") or ""))
            if p is None:
                return {"ok": False, "message": f"{req.get('name') or 'This program'} is not in the list"}
            try:
                if act == "waiting":
                    # (typed for the program from before, which was made meanwhile)
                    if self._is_open(p) and "version" in req and req["version"] != self.web.backend.program_info().get("version"):
                        return {"ok": False, "stale": True, "message": ""}
                    ok, msg = self.kept.wait_for(p.stem, req.get("set"), req.get("save") is True)
                    return {"ok": ok, "message": msg}
                if act == "together":
                    return self._together(p, req.get("with"))
                if act == "facts":
                    ok = self.kept.facts(p.stem, sid, req)
                elif act in ("keep", "let"):
                    ok = self.kept.lock(p.stem, sid, act == "keep", req.get("called") if act == "keep" else None)
                elif act == "back":
                    return self._back(p, sid)
                elif act == "copy":
                    return self._copy(p, sid, str(req.get("as") or ""))
                else:
                    return {"ok": False, "message": f"unknown action '{act}'"}
            except OSError as e:
                return {"ok": False, "message": f"Not kept: {e.strerror or e}"}
            return {"ok": ok, "message": "" if ok else "That state is not there any more"}

    def _busy(self) -> str:
        st = self.web.backend.poll()
        return "" if self.web._machine_idle(st) else f"The machine is {st.interp_state.lower()}: RESET before loading another program"

    def _is_open(self, p: Path) -> bool:
        return self.web._file_title(self.web.backend.program_info()).lower() == p.name.lower()

    def _back(self, p: Path, sid) -> dict:
        state = self.kept.state(p.stem, sid)
        why = self._busy() or (self.web._unsaved_edit() if self._is_open(p) else "")
        if why or state is None:
            return {"ok": False, "message": why or "That state is not there any more"}
        if self.kept.now(p.stem, self.web._family(p)) == sid:
            return {"ok": False, "message": f"{p.stem} is just that already"}
        if not self.before(p):
            return {"ok": False, "message": "How it is now can't be kept, so nothing was changed"}
        was = self.web._family(p)
        why = self.put_back(p, sid)
        if why:
            return {"ok": False, "message": why}
        q = next((f for f in self.web.backend.list_catalog() if f.stem.lower() == p.stem.lower()), p)
        ok, msg = self.web._load_catalog_file(q, keep=False)
        if not ok:                              # as it was
            there = {f: body for f, body in was}
            for f, _ in self.web._family(q):
                if f not in there:
                    f.unlink(missing_ok=True)
            for f, body in was:
                self.web._put(f, body)
            self.web._load_catalog_file(p, keep=False)
            return {"ok": False, "message": f"It could not be loaded, and nothing was changed: {msg}"}
        new = self.after(q, "back", again=True, **{"from": sid, "called": state.get("called"), "minutes": state.get("minutes"), "tools": state.get("tools"), "pic": state.get("pic")})
        self.kept.wait_for(p.stem, None, save=True)
        self.web._before = None
        self.web._cad_rev += 1
        return {"ok": True, "message": f"{p.stem} is as it was then. How it was until now is in its list", "id": new["id"] if new else 0}

    def _copy(self, p: Path, sid, name: str) -> dict:
        if not NAME.fullmatch(name):
            return {"ok": False, "message": "Program names use letters, 0-9, - and _ (40 at most)"}
        state = self.kept.state(p.stem, sid)
        if state is None:
            return {"ok": False, "message": "That state is not there any more"}
        folder = Path(self.web.backend.program_dir)
        taken = {q.stem.lower() for q in self.web.backend.list_catalog()} | {q.name.lower().split(".")[0] for q in folder.iterdir()}
        if name.lower() in taken or self.kept.part(name)["states"]:
            return {"ok": False, "exists": True, "message": f"{name} is there already: give another name"}
        try:
            files = self.kept.files(state)
        except (OSError, zlib.error):
            return {"ok": False, "message": "The files of that state can't be read"}
        new = self._write(folder, name, files)
        self.after(new, "copy", **{"of": p.stem, "minutes": state.get("minutes"), "tools": state.get("tools"), "pic": state.get("pic"), "what": [f"a copy of {p.stem}"]})
        return {"ok": True, "message": f"{name} is in the library", "name": new.name}

    def _together(self, p: Path, some) -> dict:
        """Numbered copies become states of this part. One that another program counts on, and the open one, stay where they are."""
        asked = {str(n).lower() for n in some} if isinstance(some, list) else set()
        copies = [q for q in self.copies().get(p.stem, []) if q.name.lower() in asked]
        if not copies:
            return {"ok": False, "message": f"There are no such copies of {p.stem}"}
        on = {str(o["based"]).lower() for o in (self.web._file_origin(q) for q in self.web.backend.list_catalog()) if o["other_side"]}
        day = {str(j.get("program") or "").lower() for j in self.web.jobs._now()["jobs"]} if switches.DAY_LIST else set()
        done, left = [], []
        if not self.before(p):
            return {"ok": False, "message": "It can't be kept, so nothing was changed"}
        for q in copies:
            why = "it is open" if self._is_open(q) else "a program for another side was made from it" if q.stem.lower() in on else "it is one of today's jobs" if q.name.lower() in day else ""
            if not why:
                try:
                    self.kept.join(p.stem, q.stem, self.web._family(q), q.stat().st_mtime)
                    self.web.to_trash(q)
                    done.append(q.stem)
                except OSError as e:
                    why = str(e.strerror or e)
            if why:
                left.append(f"{q.stem} stays: {why}")
        said = (f"{', '.join(done)} {'is' if len(done) == 1 else 'are'} in the list of {p.stem} now" if done else "") + (". " if done and left else "") + ". ".join(left)
        return {"ok": bool(done), "message": said, "done": done}
