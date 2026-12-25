"""Work on a long program that nothing else should have to wait for. A million moves are millions of objects, and Python's search for garbage goes through all of
them again and again while they are made: each time everything in the service stands still, the machine's state as well (0.6 s at 8 million letters)."""
from __future__ import annotations

import contextlib
import gc
import json
import threading
import zlib

_lock = threading.Lock()
_going = 0


@contextlib.contextmanager
def many_objects():
    """No search for garbage while so many objects are made that stay; and later ones leave them out (gc.freeze: they go when nobody has them any more, as ever)."""
    global _going
    with _lock:
        _going += 1
        if _going == 1:
            gc.disable()
    try:
        yield
    finally:
        with _lock:
            _going -= 1
            if _going == 0:
                gc.freeze()
                gc.enable()


class Many(list):
    """A long list that goes some at a time once nobody has it any more: all at once, a million moves take most of a second in which nothing else happens."""

    def __del__(self):
        while self:
            del self[-20_000:]


def _runs(values):
    """[value, how often it follows itself], ..."""
    was, n = None, 0
    for v in values:
        if v == was and n:
            n += 1
        else:
            if n:
                yield [was, n]
            was, n = v, 1
    if n:
        yield [was, n]


KEYS = {"index", "type", "start", "end", "line", "tool", "rpm", "turns", "feed_ipm", "arc"}


def _short_moves(segs: list):
    """The moves in columns, for page/program/moves.js, a fifth as long: where each ends; where it starts only when that is not the end of the one before; and
    of what stays the same for many moves (tool, speed, feed, kind, the step to the next line) how many it is good for."""
    def slices():
        for i in range(0, len(segs), 2000):
            yield segs[i:i + 2000]
    yield f'{{"n": {len(segs)}, "end": ['
    for k, some in enumerate(slices()):
        yield (", " if k else "") + json.dumps([v for s in some for v in s["end"]], separators=(",", ":"))[1:-1]
    yield '], "turns": ['
    for k, some in enumerate(slices()):
        yield (", " if k else "") + json.dumps([s.get("turns") for s in some], separators=(",", ":"))[1:-1]
    starts, arcs, was = {}, {}, None
    for i, s in enumerate(segs):
        if s["start"] != was:
            starts[i] = s["start"]
        was = s["end"]
        if "arc" in s:
            arcs[i] = s["arc"]
    columns = {"start": starts, "arc": arcs, "type": list(_runs(s["type"] for s in segs)), "tool": list(_runs(s["tool"] for s in segs)), "rpm": list(_runs(s.get("rpm") for s in segs)), "feed": list(_runs(s.get("feed_ipm") for s in segs))}
    last = 0

    def steps():
        nonlocal last
        for s in segs:
            yield s["line"] - last
            last = s["line"]
    columns["line"] = list(_runs(steps()))
    yield "], " + json.dumps(columns, separators=(",", ":"))[1:]


def json_parts(obj, short: bool = False):
    """An answer as JSON, in pieces: everything else stands still while a piece of it is written out, and as one it would be there three times over.
    short: the page can read _short_moves(); the lines of G-code are not said twice then."""
    res = obj.get("result") if isinstance(obj, dict) else None
    segs = res.get("segments") if isinstance(res, dict) else None
    if not isinstance(segs, list) or len(segs) < 5000:
        yield json.dumps(obj).encode("utf-8")
        return
    head, tail = json.dumps({**{k: v for k, v in obj.items() if k != "result"}, "result": {**res, "segments": 0}}).rsplit('"segments": 0', 1)
    if short and segs[0]["index"] == 0 and all(s.keys() <= KEYS for s in segs[::97]):
        yield f'{head}"short": '.encode("utf-8")
        for p in _short_moves(segs):
            yield p.encode("utf-8")
        yield tail.encode("utf-8")
        return
    yield f'{head}"segments": ['.encode("utf-8")
    for i in range(0, len(segs), 2000):
        yield ((", " if i else "") + json.dumps(segs[i:i + 2000])[1:-1]).encode("utf-8")
    yield f"]{tail}".encode("utf-8")


def packed(parts):
    """the same, packed (gzip) as it comes"""
    z = zlib.compressobj(1, zlib.DEFLATED, 31)
    for p in parts:
        got = z.compress(p)
        if got:
            yield got
    yield z.flush()


def chunks(parts, least: int = 1 << 16):
    """how HTTP/1.1 sends what nobody knows the length of yet"""
    some, n = [], 0
    for p in parts:
        some.append(p)
        n += len(p)
        if n >= least:
            yield b"%x\r\n%b\r\n" % (n, b"".join(some))
            some, n = [], 0
    if n:
        yield b"%x\r\n%b\r\n" % (n, b"".join(some))
    yield b"0\r\n\r\n"
