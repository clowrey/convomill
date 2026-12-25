"""The small picture of a program's finished part, for the button and the program list.

  GET  /api/catalog/small?name=NAME.ngc&v=MARK  the picture (PNG), for good: what is behind an address with a mark in it never changes. 404: there is none like that (any more)
  GET  /api/catalog/small?name=NAME.ngc         {ok, v: the mark of the part as it is now, of: "part" | "cut", there: there is one of it, draw: one is wanted}
  POST /api/catalog                             {"action": "small", "name", "v": the mark it was drawn for, "data": the PNG as base64}

The page draws it (page/library/small_paint.js, next_small.js) when a program is opened or made; nothing is built for it here. The mark is worked out of all that the picture depends on: the part's
Python, its setup, its STEP file, and for a plate how the parts lie in it; or, where there is no part, the program and its block. So one that was drawn before a change is not shown after it.
In /api/catalog each program has "small": the mark of its picture, "" when there is none.

The file is NAME.ngc.small.png beside the program, with its mark written in it. It goes along when the program is deleted; it is in no .millpart file, and .gitignore names it. The examples
have theirs in example_pictures.json, by their marks, so also under another name (examples/example_pictures.py makes them). Nothing here moves the machine.
"""
from __future__ import annotations

import base64
import binascii
import hashlib
import json
import struct
import zlib
from pathlib import Path

import folders

STYLE = 1                       # another way to draw them: all are drawn anew
MOST = 6000                     # bytes of one
WIDE, HIGH = 116, 88
FILE = ".small.png"
EXAMPLES = folders.REPO / "examples" / "example_pictures.json"
_SIGN = b"\x89PNG\r\n\x1a\n"


def _chunk(kind: bytes, body: bytes) -> bytes:
    return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))


def clean(raw: bytes, mark: str = "") -> bytes:
    """the PNG with nothing in it but the picture, and its mark; ValueError: it is not one of ours"""
    if len(raw) > MOST or raw[:8] != _SIGN:
        raise ValueError("no such picture")
    i, parts = 8, []
    while i < len(raw):
        if i + 12 > len(raw):
            raise ValueError("broken off")
        n, kind = struct.unpack(">I4s", raw[i:i + 8])
        body = raw[i + 8:i + 8 + n]
        if raw[i:i + 12 + n] != _chunk(kind, body):
            raise ValueError("broken")
        parts.append((kind, body))
        i += 12 + n
    if [k for k, _ in parts] != [b"IHDR", b"PLTE", b"IDAT", b"IEND"] or parts[0][1] != struct.pack(">IIBBBBB", WIDE, HIGH, 8, 3, 0, 0, 0) or parts[3][1]:
        raise ValueError("another kind of picture")
    colours, room, z = len(parts[1][1]), (WIDE + 1) * HIGH, zlib.decompressobj()
    try:
        rows = z.decompress(parts[2][1], room + 1)
    except zlib.error:
        raise ValueError("broken") from None
    if len(rows) != room or not z.eof or z.unused_data or not 0 < colours <= 768 or colours % 3 or max(rows) >= colours // 3 or any(rows[::WIDE + 1]):
        raise ValueError("not all of a picture")
    parts.insert(1, (b"tEXt", b"mark\0" + mark.encode("ascii")))
    return _SIGN + b"".join(_chunk(k, b) for k, b in parts)


def mark_in(body: bytes) -> str:
    """the mark that clean() wrote in it"""
    at = body.find(b"tEXtmark\0", 0, 64)
    return body[at + 9:at + 25].decode("ascii", "replace") if at > 0 else ""


def mark_of(raw: dict, script: str) -> str:
    """of a part, as its .cad.json has it: 16 hex digits"""
    step, cam = raw.get("part_step"), raw.get("part_cam")
    drawn = [step.get("mark") or step.get("name")] if isinstance(step, dict) else []
    nest = cam["nest"] if isinstance(cam, dict) and cam.get("nest") else None
    return _hash([STYLE, "part", script, str(raw.get("part_setup") or ""), drawn, nest])


def _hash(what) -> str:
    return hashlib.sha256(json.dumps(what, sort_keys=True).encode("utf-8")).hexdigest()[:16]


class SmallPictures:
    """app: the WebConsole; script_of(raw): the Python of the part in a .cad.json, "" when there is none"""

    def __init__(self, app, script_of):
        self.app, self.script_of = app, script_of
        self._parts: dict = {}
        self._cuts: dict = {}
        self._files: dict = {}
        self._came: dict[str, str] | None = None

    @staticmethod
    def _stamp(p: Path) -> tuple | None:
        try:
            st = p.stat()
        except OSError:
            return None
        return (str(p), st.st_mtime_ns, st.st_size)

    def examples(self) -> dict[str, str]:
        if self._came is None:
            try:
                self._came = dict(json.loads(EXAMPLES.read_text(encoding="utf-8")))
            except (OSError, ValueError):
                self._came = {}
        return self._came

    def _part(self, side: Path) -> tuple[str, object]:
        """(the mark of the part in this .cad.json, "" without one; the program's block)"""
        key = self._stamp(side)
        if key is None:
            return "", None
        if key not in self._parts:
            try:
                raw = json.loads(side.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                raw = {}
            raw = raw if isinstance(raw, dict) else {}
            script = self.script_of(raw)
            self._parts[key] = (mark_of(raw, script) if script.strip() else "", raw.get("stock_bbox"))
        return self._parts[key]

    def now(self, p: Path) -> tuple[str, str]:
        """(the mark of the picture this program should have, "part" or "cut")"""
        side = p.with_name(f"{p.stem}.cad.json")
        mark, block = self._part(side)
        if mark:
            return mark, "part"
        args = p.with_name(f"{p.stem}.args")
        key = (self._stamp(p), self._stamp(side), self._stamp(args))
        if key not in self._cuts:
            try:
                said = args.read_text(encoding="utf-8", errors="replace") if args.is_file() else ""
                self._cuts[key] = _hash([STYLE, "cut", hashlib.sha256(p.read_bytes()).hexdigest(), said, block])
            except OSError:
                return "", "cut"
        return self._cuts[key], "cut"

    @staticmethod
    def file(p: Path) -> Path:
        return p.with_name(p.name + FILE)

    def _kept(self, p: Path) -> str:
        """the mark of the one beside this program, "" without one"""
        key = self._stamp(self.file(p))
        if key is None:
            return ""
        if key not in self._files:
            try:
                with self.file(p).open("rb") as f:
                    self._files[key] = mark_in(f.read(80))
            except OSError:
                return ""
        return self._files[key]

    def listed(self, p: Path) -> str:
        """for the program list: the mark of its picture, "" when there is none of it as it is now"""
        kept = self._kept(p)
        if not kept and not self._part(p.with_name(f"{p.stem}.cad.json"))[0]:
            return ""                           # (a long program is not read for that)
        mark = self.now(p)[0]
        return mark if mark and (mark == kept or mark in self.examples()) else ""

    def picture(self, name: str, v: str) -> bytes | None:
        p = self.app._catalog_path(name)
        if p is None or not v:
            return None
        try:
            if self._kept(p) == v:
                return self.file(p).read_bytes()
            return base64.b64decode(self.examples()[v]) if v in self.examples() else None
        except (OSError, ValueError):
            return None

    def asked(self, name: str) -> dict:
        p = self.app._catalog_path(name)
        if p is None:
            return {"ok": False, "message": f"{name} is not in the catalog"}
        v, of = self.now(p)
        there = bool(v) and self.listed(p) == v
        return {"ok": True, "v": v, "of": of, "there": there, "draw": bool(v) and not there and not (of == "cut" and self._changed(p))}

    def _changed(self, p: Path) -> bool:
        """it is the open one, and has changes that are in no file: what is seen is not what the file cuts"""
        app = self.app
        return app._file_title(app.backend.program_info()).lower() == p.name.lower() and bool(app._unsaved_edit())

    def put(self, req: dict) -> dict:
        p = self.app._catalog_path(str(req.get("name") or ""))
        if p is None:
            return {"ok": False, "message": "That program is not in the catalog"}
        v, of = self.now(p)
        if not v or req.get("v") != v or (of == "cut" and self._changed(p)):
            return {"ok": False, "message": "The program was changed since: its picture was not kept"}
        data = req.get("data")
        try:
            if not isinstance(data, str) or len(data) > 2 * MOST:
                raise ValueError("too big")
            body = clean(base64.b64decode(data, validate=True), v)
        except (ValueError, binascii.Error):
            return {"ok": False, "message": "That is no small picture of a part"}
        self.app._put(self.file(p), body)
        return {"ok": True, "v": v}

    def made(self, p: Path, was: Path | None = None) -> None:
        """the program was made anew (was: the one of the other kind that it replaces): the picture of another part goes"""
        try:
            if was is not None:
                self.file(was).unlink(missing_ok=True)
            if self.file(p).is_file() and self._kept(p) != self.now(p)[0]:
                self.file(p).unlink(missing_ok=True)
        except OSError:
            pass
