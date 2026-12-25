"""Photos of the clamped part: taken at Get ready, at a turn or at the end, kept with the program, and shown the next time it is set up.

  GET  /api/photos?program=NAME.ngc         {ok, program, photos: [{id, holding, when, at, same, sheet, w, h}]}, the newest first, without the pictures
  GET  /api/photos?program=NAME.ngc&id=ID   {ok, photo: the same with "data": the JPEG as base64}
  POST /api/photos                          {"action": "add", "program", "holding": 1, 2, ... or 0: the finished part, "when": "ready" | "turn" | "end", "data": base64}
                                            {"action": "drop", "program", "id"} | {"action": "sheet", "program", "id", "on"}: on the setup sheet or not

The page makes the picture small and turns it the right way up before it sends it (page/get-ready/next_photos.js). What a phone writes into a picture beside the picture
itself (the place, the time, the phone, a small second picture, a short film behind its end) is taken out here once more, whoever sent it: clean() writes the JPEG
anew from the parts that are needed to draw it.

The file is NAME.photos.json beside the program. It goes along when the program is deleted; it is not in a .millpart file, and .gitignore names it: a photo shows
somebody's shop. same: the program is still the one that was cut then (program_mark). Nothing here moves the machine.
"""
from __future__ import annotations

import base64
import binascii
import json
import os
import threading
import time
from pathlib import Path

from console_core import program_mark

MOST_BYTES = 500_000        # of one picture
SIDE = 1600                 # pixels, the longer one
EACH = 4                    # for one holding: the oldest makes room
MOST = 24                   # for one program
HOLDINGS = 40
WHEN = ("ready", "turn", "end")
FILE = ".photos.json"


def clean(raw: bytes) -> tuple[bytes, int, int]:
    """(the JPEG without anything that is not needed to draw it, its width, its height); ValueError: it is none"""
    if raw[:2] != b"\xff\xd8":
        raise ValueError("no JPEG")
    out, i, size, drawn = [b"\xff\xd8"], 2, None, False
    while True:
        while raw[i:i + 2] == b"\xff\xff":
            i += 1
        if i + 2 > len(raw) or raw[i] != 0xFF:
            raise ValueError("broken off")
        kind = raw[i + 1]
        if kind == 0xD9:                        # its end: what comes behind it belongs to no picture
            break
        if kind in (0x00, 0x01, 0xD8) or 0xD0 <= kind <= 0xD7:
            raise ValueError("no such part")
        long = int.from_bytes(raw[i + 2:i + 4], "big")
        part = raw[i:i + 2 + long]
        if long < 2 or len(part) < 2 + long:
            raise ValueError("broken off")
        i += 2 + long
        if 0xC0 <= kind <= 0xCF and kind not in (0xC4, 0xC8, 0xCC):
            if long < 8 or size:
                raise ValueError("no size")
            size = int.from_bytes(part[7:9], "big"), int.from_bytes(part[5:7], "big")
        elif kind not in (0xC4, 0xDA, 0xDB, 0xDD):          # tables, the picture and its restarts; not E0 to EF and FE, where words and places are
            continue
        out.append(part)
        if kind == 0xDA:
            end = i
            while True:
                end = raw.find(b"\xff", end)
                if end < 0 or end + 1 >= len(raw):
                    raise ValueError("broken off")
                if raw[end + 1] == 0 or 0xD0 <= raw[end + 1] <= 0xD7:
                    end += 2
                    continue
                break
            out.append(raw[i:end])
            i, drawn = end, True
    if not size or not drawn or min(size) < 1:
        raise ValueError("nothing is drawn")
    return b"".join([*out, b"\xff\xd9"]), *size


def _whole(v, least: int, most: int) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and least <= v <= most


class Photos:
    """app: server.py's WebConsole, for its list of programs"""

    def __init__(self, app):
        self.app = app
        self.version = 0                    # another one when a photo was taken or taken out: pages ask again then
        self._lock = threading.RLock()
        self._marks: dict[str, tuple] = {}

    @staticmethod
    def file_of(program: Path) -> Path:
        return program.with_name(program.stem + FILE)

    def _mark(self, p: Path) -> str:
        try:
            st = p.stat()
            now = (st.st_mtime_ns, st.st_size)
            kept = self._marks.get(str(p))
            if not kept or kept[0] != now:
                kept = (now, program_mark(p.read_text(encoding="utf-8", errors="replace"), p.suffix.lower() == ".dp")[:16])
                self._marks = {str(p): kept}
            return kept[1]
        except OSError:
            return ""

    def _read(self, p: Path) -> list[dict]:
        """the photos of this program, the newest first, as far as they make sense"""
        try:
            f = self.file_of(p)
            raw = json.loads(f.read_text(encoding="utf-8")) if f.stat().st_size < 2 * MOST * MOST_BYTES else None
            rows = raw["photos"]
        except (OSError, ValueError, KeyError, TypeError):
            return []
        good = [q for q in rows if isinstance(q, dict) and _whole(q.get("id"), 1, 10 ** 9) and _whole(q.get("holding"), 0, HOLDINGS) and q.get("when") in WHEN and _whole(q.get("at"), 0, 10 ** 11)
                and _whole(q.get("w"), 1, SIDE) and _whole(q.get("h"), 1, SIDE) and isinstance(q.get("data"), str) and len(q["data"]) <= MOST_BYTES * 4 // 3 + 4] if isinstance(rows, list) else []
        return sorted(good, key=lambda q: -q["id"])[:MOST]

    def _write(self, p: Path, rows: list[dict]) -> None:
        f = self.file_of(p)
        if not rows:
            f.unlink(missing_ok=True)
        else:
            tmp = f.with_name(f.name + ".tmp")
            tmp.write_text(json.dumps({"photos": rows}), encoding="utf-8")
            os.replace(tmp, f)
        self.version += 1

    def shown(self, program: str, one: str = "") -> dict:
        with self._lock:
            p = self.app._catalog_path(str(program))
            rows = self._read(p) if p else []
            mark = self._mark(p) if rows else ""

            def said(q: dict) -> dict:
                return {**{k: q[k] for k in ("id", "holding", "when", "at", "w", "h")}, "same": q.get("mark") == mark, "sheet": q.get("sheet") is True}
            if one:
                got = next((q for q in rows if str(q["id"]) == one), None)
                return {"ok": True, "photo": {**said(got), "data": got["data"]}} if got else {"ok": False, "message": "That photo is not there any more"}
            return {"ok": True, "program": str(program), "photos": [said(q) for q in rows]}

    def action(self, req: dict) -> dict:
        """Only who may run the machine gets here (login.py)"""
        act = req.get("action")
        with self._lock:
            p = self.app._catalog_path(str(req.get("program") or ""))
            if p is None:
                return {"ok": False, "message": "Save the program first: a photo is kept with it"}
            rows = self._read(p)
            try:
                if act == "add":
                    return self._add(p, rows, req)
                if act not in ("drop", "sheet"):
                    return {"ok": False, "message": "That is not known here"}
                mine = next((q for q in rows if q["id"] == req.get("id")), None)
                if mine is None:
                    return {"ok": False, "message": "That photo is not there any more"}
                if act == "drop":
                    self._write(p, [q for q in rows if q is not mine])
                    return {**self.shown(p.name), "message": "The photo is taken out"}
                mine["sheet"] = req.get("on") is True
                self._write(p, rows)
                return {**self.shown(p.name), "message": "It is on the setup sheet now" if mine["sheet"] else "It is not on the setup sheet any more"}
            except OSError as e:
                return {"ok": False, "message": f"The photo could not be kept: {e.strerror}"}

    def _add(self, p: Path, rows: list[dict], req: dict) -> dict:
        n, when, data = req.get("holding"), req.get("when"), req.get("data")
        if not _whole(n, 0, HOLDINGS) or when not in WHEN or not isinstance(data, str):
            return {"ok": False, "message": "That is no photo"}
        if len(data) > MOST_BYTES * 4 // 3 + 4:
            return {"ok": False, "message": "This picture is too big"}
        try:
            body, w, h = clean(base64.b64decode(data, validate=True))
        except (binascii.Error, ValueError):
            return {"ok": False, "message": "This picture can't be read"}
        if max(w, h) > SIDE:
            return {"ok": False, "message": "This picture is too big"}
        new = {"id": max([q["id"] for q in rows], default=0) + 1, "holding": n, "when": when, "at": int(time.time()), "mark": self._mark(p), "sheet": False, "w": w, "h": h, "data": base64.b64encode(body).decode("ascii")}
        kept, same = [new], 1
        for q in rows:                          # the newest first
            same += q["holding"] == n
            if (q["holding"] != n or same <= EACH) and len(kept) < MOST:
                kept.append(q)
        self._write(p, kept)
        return {**self.shown(p.name), "message": "The photo is kept with the program" + (". The oldest one made room for it" if len(kept) <= len(rows) else "")}
