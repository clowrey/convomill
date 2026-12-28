"""The page's own files (folders.py says where they lie), sent so that a page opens soon: packed (gzip kept ready), named by their version, and asked for in one go.

A page is some 170 small modules that import each other. Fetched one after the other as they are found, that is five rounds over the network, and after a new
version a browser could still hold some of the old ones. So the text of a page, and nothing else, is asked for every time. All it loads has an
address with the version of all files together in it: /v/3f2a.../next.js. What is behind such an address never changes, so the browser keeps it and does not
ask again; a new version has new addresses, all of them, and an old module never meets a new one: the modules name each other by where they lie (./x.js), so what a
module of one version asks for is of the same version. The list of all that a page needs at its start stands in its head (modulepreload), so that none of it is found late.

The files on disk are looked at each time a page is opened: a changed one is taken with the next reload, as ever. An open page may still ask for a part of
itself (page/later.js) after that: the last few versions stay in memory. One that is not there any more, after a new start of the service, is a 404,
never another version's file; the page then asks for a reload.

The plain addresses (/next.js) go on as they were, for whoever has them; the browser asks each time whether they are the same (ETag)."""
from __future__ import annotations

import gzip
import hashlib
import mimetypes
import re
import posixpath
import threading
from pathlib import Path

import app_version
import folders

CODE = (".js", ".mjs", ".css", ".py")
TEXTS = (".json", ".html")                       # and these belong to a version of the page, too; its pictures do not
PICTURES = (".jpg", ".png", ".webp", ".svg")
PACK = CODE + (".html", ".json", ".svg", ".txt")
KEEPS = 3                                       # versions of the page in memory, the newest among them
SMALL = 600                                     # bytes: less is not worth packing
FOR_GOOD = "private, max-age=31536000, immutable"
ASK = "no-cache"                                # kept, but never used without asking (ETag)
_V = re.compile(r"^/v/([0-9a-f]{16})/(.+)$")
_IMPORT = re.compile(r"""^\s*(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]""", re.M)
_TAG = re.compile(r"""\b(src|href)=(["'])([\w./-]+\.(?:js|css))\2""")
_SHEET = re.compile(r"""<link rel="stylesheet"[^>]*>\n?""")
_ENTRY = re.compile(r"""<script type="module" src="([^"]+)"></script>""")


def without_version(path: str) -> str:
    """/v/3f2a.../next.js -> /next.js; any other path as it is (login.py asks whose file it is)"""
    m = _V.match(path)
    return "/" + m[2] if m else path


def has_version(path: str) -> bool:
    return path.startswith("/v/")


def kind_of(name: str) -> str:
    if name.endswith((".js", ".mjs")):
        return "text/javascript"
    return mimetypes.guess_type(name)[0] or "application/octet-stream"


def pack(body: bytes, level: int = 6) -> bytes:
    return gzip.compress(body, level, mtime=0)


def beside(name: str, at: str) -> str:
    """the address that a file means by "./x.js", "../y/x.js" or "/x.js" """
    return posixpath.normpath(posixpath.join("/", posixpath.dirname(name), at)).lstrip("/")


def imports_of(name: str, text: str) -> list[str]:
    """the files a module needs before it can start, by their addresses"""
    return [beside(name, m[1] or m[2]) for m in _IMPORT.finditer(text)]


def tags(name: str, text: str, to) -> str:
    """a page with other addresses for its scripts and sheets: to(address) says which, None leaves one as it is"""
    def other(m):
        at = to(beside(name, m[3]))
        return m[0] if at is None else f"{m[1]}={m[2]}{at}{m[2]}"
    return _TAG.sub(other, text)


def with_pages(book: str, more: list[str]) -> str:
    """The handbook with the pages of what lies beside the page: each a line for its list, and then the page"""
    for page in more:
        line, _, article = page.partition("\n")
        book = book.replace("    <!-- and their names -->\n", f"{line}\n    <!-- and their names -->\n").replace("<!-- pages of what lies beside the page", f"{article}\n<!-- pages of what lies beside the page")
    return book


class Sent:
    """one file as it goes out: its bytes, packed if that is worth it, and its mark"""
    __slots__ = ("kind", "body", "packed", "mark")

    def __init__(self, name: str, body: bytes):
        self.kind = kind_of(name)
        self.mark = '"' + hashlib.sha256(body).hexdigest()[:20] + '"'
        packed = pack(body) if len(body) > SMALL and name.endswith(PACK) else None
        self.packed = packed if packed is not None and len(packed) < 0.9 * len(body) else None
        self.body = body if self.packed is None else None          # (kept once: whoever can't unpack gets it unpacked here)

    def bytes(self, packs: bool) -> tuple[bytes, bool]:
        if self.packed is None:
            return self.body, False
        return (self.packed, True) if packs else (gzip.decompress(self.packed), False)


class Version:
    """All files of the page as they were at one moment."""

    def __init__(self, raw: dict[str, bytes]):
        h = hashlib.sha256()
        for name in sorted(raw):
            h.update(f"{name}\0{len(raw[name])}\0".encode())
            h.update(raw[name])
        self.id = h.hexdigest()[:16]
        self.names = frozenset(raw)
        self._needs = {n: [q for q in imports_of(n, b.decode("utf-8", "replace")) if q in raw] for n, b in raw.items() if n.endswith((".js", ".mjs"))}
        self._raw = dict(raw)
        self._sent: dict[str, Sent] = {}
        self._lock = threading.Lock()

    def dressed(self, name: str, text: str) -> str:
        """a page with this version in the address of all that it loads"""
        if name.endswith("/handbook.html") or name == "handbook.html":
            text = with_pages(text, [self.text(n) for n in sorted(self.names) if n.startswith(folders.ADD_ONS) and n.endswith("/handbook_page.html")])
        if name.endswith(".html"):
            text = app_version.in_page(text)
            text = tags(name, text, lambda at: f"/v/{self.id}/{at}" if at in self.names else None)
            first = [n for m in _ENTRY.finditer(text) for n in self.first(without_version(m[1])[1:])]
            links = "".join(f'<link rel="modulepreload" href="/v/{self.id}/{n}">\n' for n in dict.fromkeys(first))
            if folders.address_of("add_ons.js") in first:           # what lies beside the page (page/add_ons.js)
                links += "".join(f'<meta name="add-on" content="/v/{self.id}/{n}">\n' for n in sorted(self.names) if n.startswith(folders.ADD_ONS) and n.endswith("/add_on.js"))
            sheets = list(_SHEET.finditer(text))            # (what is seen first is asked for first)
            at = sheets[-1].end() if sheets else text.find("</head>")
            return text[:at] + links + text[at:] if at >= 0 else text
        return text

    def first(self, entry: str) -> list[str]:
        """all modules that a page needs before it starts, the entry first and then as they are found"""
        out, seen = [entry] if entry in self.names else [], {entry}
        for n in out:
            for q in self._needs.get(n, ()):
                if q not in seen:
                    seen.add(q)
                    out.append(q)
        return out

    def get(self, name: str) -> Sent | None:
        got = self._sent.get(name)
        if got is None and name in self.names:
            with self._lock:
                got = self._sent.get(name)
                if got is None:
                    got = self._sent[name] = Sent(name, self._raw.pop(name))
        return got

    def text(self, name: str) -> str:
        return self.get(name).bytes(False)[0].decode("utf-8")

    def ready(self) -> None:
        for n in sorted(self.names):
            self.get(n)


class PageFiles:
    def __init__(self, page: dict[str, Path] | None = None):
        """page: as folders.PAGE, which it is when nothing is said"""
        self.folders = page if page is not None else folders.PAGE
        self._lock = threading.Lock()
        self._stamp: tuple | None = None
        self._kept: list[Version] = []          # the newest first
        self._plain: dict[str, tuple[tuple, Sent]] = {}

    def _files(self) -> dict[str, Path]:
        """what belongs to the page's version: its code and its texts, not its pictures and not the parts that were built beforehand"""
        return {at: p for at, p in folders.files_in(self.folders).items() if (p.suffix in CODE or p.suffix in TEXTS) and p.parent.name != "prebuilt"}

    def now(self) -> Version:
        """the version on disk"""
        files = self._files()
        stamp = tuple((n, (st := p.stat()).st_mtime_ns, st.st_size) for n, p in sorted(files.items()))
        with self._lock:
            if stamp != self._stamp:
                new = Version({n: p.read_bytes() for n, p in files.items()})
                same = next((v for v in self._kept if v.id == new.id), None)
                self._kept = [same or new, *(v for v in self._kept if v is not same)][:KEEPS]
                self._stamp = stamp
            return self._kept[0]

    def ready(self) -> None:
        """Pack all of it, so that the first visitor does not wait for that."""
        self.now().ready()

    def of_version(self, path: str) -> Sent | None:
        """the file of an address with a version in it; None: there is none like that (any more)"""
        m = _V.match(path)
        if not m:
            return None
        with self._lock:
            v = next((v for v in self._kept if v.id == m[1]), None)
        if v is None:
            v = self.now()                      # (after a new start of the service: the same files, or not)
        return v.get(m[2]) if v.id == m[1] else None

    def page(self, name: str, p: Path) -> Sent:
        """a page (name: the address of its file) with this version in all that it loads"""
        v = self.now()
        return self._once("page " + name, (v.id, p.stat().st_mtime_ns, p.stat().st_size), name, lambda: v.dressed(name, p.read_text(encoding="utf-8")).encode("utf-8"))

    def bare(self, name: str, p: Path) -> Sent:
        """a page that loads its files by their plain addresses: the login, for who may not have anything else yet"""
        st = p.stat()
        return self._once("bare " + name, (st.st_mtime_ns, st.st_size), name, lambda: tags(name, p.read_text(encoding="utf-8"), lambda at: "/" + at).encode("utf-8"))

    def plain(self, p: Path) -> Sent:
        st = p.stat()
        return self._once(str(p), (st.st_mtime_ns, st.st_size), p.name, p.read_bytes)

    def _once(self, key: str, of: tuple, name: str, read) -> Sent:
        got = self._plain.get(key)
        if got is None or got[0] != of:
            got = self._plain[key] = (of, Sent(name, read()))
        return got[1]


def accepts_gzip(headers) -> bool:
    """whether the browser unpacks gzip (gzip;q=0 says that it does not)"""
    for q in str(headers.get("Accept-Encoding") or "").lower().split(","):
        name, _, more = q.strip().partition(";")
        if name.strip() == "gzip":
            return not re.fullmatch(r"q=0(\.0*)?", more.replace(" ", ""))
    return False


def knows(headers, mark: str) -> bool:
    """whether the browser has it already"""
    said = str(headers.get("If-None-Match") or "")
    return any(q.strip().removeprefix("W/") == mark for q in said.split(","))


LONG = 32_768                   # bytes: an answer from here on is worth packing on its way to another computer (and is sent apart from its head)


def far(h) -> bool:
    """whether an answer goes over the network, to somebody who unpacks it: on this computer packing would only take time"""
    addr = str((getattr(h, "client_address", None) or ("",))[0])
    return bool(getattr(h, "server", None)) and not addr.startswith("127.") and addr not in ("::1", "::ffff:127.0.0.1") and accepts_gzip(h.headers)
