"""Run the web console inside a browser page (Pyodide): no HTTP server, no threads.

The offline page (online-copy/build.py makes it) writes the repo's Python files into Pyodide's
file system, then:
  boot(last, seed)          makes the demo machine (MockBackend) and the WebConsole
  know(later)               before boot(): what the list says of the programs that are not here yet (bundle.json, "later")
  tick()                    one pass of the tick loop; a JS timer calls it every TICK_S.
                            Returns the state JSON when it changed (the /api/events stream), else ""
  answer(method, path, body)
                            one /api/... request through server.py's own handler, so the routing
                            is the real one: (status, content type, body as bytes)
  request(method, path, body)
                            the same as JSON [status, content type, body]
"""
from __future__ import annotations

import io
import json
import sys
import types
import zlib
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import folders  # noqa: E402

folders.import_all()

import server  # noqa: E402

_app = None
_handler = None
_seq = -1
_fresh = True


AI_OFF = "This offline copy has no AI assistant."


def _no_ai(self):
    self._ai_error = AI_OFF
    return None


def _tools_version(self, table_only: bool = False) -> int:
    """tools_version() by what the table says, not by when and where its file was written: the same in every browser, and beforehand (first_answers.py)"""
    tbl = self.backend.tool_table_path
    try:
        st = tbl.stat()
        at = (str(tbl), st.st_mtime_ns, st.st_size, st.st_ino)
        if self._table_said[0] != at:
            self._table_said = (at, zlib.crc32(tbl.read_bytes()))
        said = self._table_said[1]
    except OSError:
        said = "missing"
    return zlib.crc32((f"{said}" if table_only else f"{said}|{self._tools_rev}").encode("utf-8"))


def know(later: str) -> None:
    """later: {path: [bytes, how many lines count, title]}: the list says it without reading them (offline_host.js fetches one when it is read)"""
    for rel, (size, count, title) in json.loads(later).items():
        p = folders.REPO / rel
        server.WebConsole._summary_cache[(str(p), p.stat().st_mtime_ns, size)] = {"count": count, "title": title}


def forget() -> None:
    """a program could not be fetched: what was worked out without it does not count"""
    server.WebConsole._preview_cache = {}


def boot(last: str = "", seed: int = 0) -> str:
    """last: the program that was open when the visitor left (opened()); without it, or when it is gone, the default one.
    seed: the page shows the answers made beforehand (first_answers.py) and goes on from them: its program versions begin with this number, and
    it is not ready to simulate but at rest, which is what the new page asks for as its first thing"""
    global _app, _handler, _seq, _fresh
    server.PROGRAM_MOST = 5_000_000         # a browser's tab does not hold the longest ones, and would end without a word
    backend = server.make_backend(demo=True)
    if seed:
        backend._program_version = int(seed)
    names = {p.name.upper(): p.name for p in backend.list_catalog()}
    server.WebConsole.tools_version, server.WebConsole._table_said = _tools_version, (None, 0)         # (it asks while it is being made)
    _app = server.WebConsole(backend, default_program=names.get(last.upper(), server.DEFAULT_PROGRAM))     # demo: tool table copied to a temp dir
    _app.jobs = server.Jobs(_app, Path(backend.program_dir) / "_jobs.json")          # (a file like the visitor's own programs: the browser keeps it)
    _app.states.open(Path(backend.program_dir) / ".history", room=60_000_000, most=30)         # (and these)
    _app.papers.path = lambda: Path(backend.program_dir) / "_papers.json"            # (and so are quotes and invoices, with their pictures)
    _app.blocks.path = lambda: Path(backend.program_dir) / "_blocks.json"            # (and so are one's own building blocks)
    _app._ensure_ai = types.MethodType(_no_ai, _app)    # no model, no API key, no network here
    if not seed:
        _app.command("simulate", True)                  # there is no machine here: open ready to simulate
    if opened().upper() not in names:                   # it no longer loads
        _app._load_catalog_file(_app._catalog_path(server.DEFAULT_PROGRAM))
    _handler, _seq, _fresh = server.make_handler(_app), -1, True
    return json.dumps({"backend": backend.poll().backend_name, "tick_s": server.TICK_S})


def opened() -> str:
    """the file the open program came from: an edit loads it again under the control's 8-character name"""
    title = Path(str(_app.backend.poll().program_file or "")).name
    file = _app._opened_file
    return file if file and title.upper() == Path(file).stem.upper()[:8] + ".DP" else title


def tick() -> str:
    global _seq, _fresh
    try:
        _app.tick_once()
    except Exception as exc:  # same as the tick thread: keep going, report it
        print(f"[convomill-web] tick error: {exc}", file=sys.stderr)
    fresh = _app.fresh()                    # (not while the tick fails: the page then can't be sure that nothing moves)
    if (_app._state_seq, fresh) == (_seq, _fresh):
        return ""
    _seq, _fresh = _app._state_seq, fresh
    return _app._state_json if fresh else json.dumps({**json.loads(_app._state_json), "fresh": False}, separators=(",", ":"))


def request(method: str, path: str, body: str = "") -> str:
    status, ctype, payload = answer(method, path, body)
    return json.dumps([status, ctype, payload.decode("utf-8", "replace")])


def answer(method: str, path: str, body: str = "") -> tuple[int, str, bytes]:
    """(bytes: as a string, Pyodide hands it to the page letter by letter, which takes gigabytes for the moves of a long program)"""
    raw = (body or "").encode("utf-8")
    h = _handler.__new__(_handler)
    h.command, h.path, h.request_version = method, path, "HTTP/1.1"
    h.requestline = f"{method} {path} HTTP/1.1"
    h.client_address = ("page", 0)
    h.close_connection = True
    h.headers = {"Content-Length": str(len(raw)), "Content-Type": "application/json"}
    h.rfile, h.wfile = io.BytesIO(raw), io.BytesIO()
    getattr(h, "do_" + method)()
    head, _, payload = h.wfile.getvalue().partition(b"\r\n\r\n")
    lines = head.decode("latin-1").split("\r\n")
    status = int(lines[0].split(" ", 2)[1])
    ctype = next((ln.split(":", 1)[1].strip() for ln in lines[1:] if ln.lower().startswith("content-type:")), "")
    return status, ctype, payload
