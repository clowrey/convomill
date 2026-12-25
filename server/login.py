"""The login: who may only look at the machine, and who may run and change things.

Every request passes admit() before server.py's do_GET or do_POST sees it (the Gate below), and is closed unless it is on a list here:
  OPEN     the login page and what it needs: everybody
  LOOK     state, programs, parts, drawings: whoever may look
  STOPS    E-stop, stop, reset (ends what runs), letting go of a jog: everybody, before anything else is asked
  all else, also a route that somebody adds and forgets to list: whoever may run the machine
Which of them somebody is (level()):
  no password set, a mock machine or a simulator   may run: nothing is asked
  no password set, and something can move          may look. A password is set at the machine only: a command, or the page on its own screen
  a password is set                                may look (or nothing, by the setting "looking"), and run after logging in

One password runs the machine; a second one, only to look, can be set as well. The file holds salted scrypt hashes and is the owner's alone;
whoever can write it (somebody at the computer) can always set a new password. A session is a random token in a cookie, in memory only: it ends
after some hours, after a shorter time without use (then it may still look), with a new password and with the service. Ending it does nothing to a cut.

  server.py --set-password            asks for it twice. Also --set-look-password, --looking, --login-hours, --log-out-everybody,
                                      --remove-password and --login; the service that runs takes the change at once
  GET  /api/login                     {set, real, may: run|look|"", here, looking: free|password, broken}
  POST /api/login                     {"action": "login", "password"} | logout | logout_all | {"action": "set", "password", "old", "looking"}: at the machine only

It protects from people and programs on the network, not from somebody at the computer, and over plain HTTP not from somebody who listens (README)."""
from __future__ import annotations

import base64
import binascii
import contextlib
import errno
import hashlib
import hmac
import ipaddress
import json
import os
import re
import secrets
import socket
import stat
import sys
import threading
import time
import unicodedata
import urllib.parse
from dataclasses import dataclass
from pathlib import Path

import folders
import page_files
from hardware import Hardware

folders.import_all()
import settings  # noqa: E402

LOOK, RUN = 1, 2
MAY = {0: "", LOOK: "look", RUN: "run"}

# ------------------------------------------------------------------ the routes
OPEN = frozenset({"/login.html", "/api/login", *("/" + folders.address_of(n) for n in ("login_page.js", "login.js", "page.css"))})
LOOKS = frozenset({"", *(p for p in folders.PAGES if p != "/login.html"), "/api/events", "/api/program", "/api/editor", "/api/catalog", "/api/catalog/preview", "/api/catalog/pack", "/api/catalog/small",
                   "/api/part", "/api/part/sides", "/api/part/step", "/api/part/dxf", "/api/part/svg", "/api/tools", "/api/tools/library", "/api/runs", "/api/jobs", "/api/jobs/program", "/api/history", "/api/history/state", "/api/photos", "/api/run/address", "/api/alerts",
                   "/api/mdi", "/api/jog", "/api/setup", "/api/status", "/api/classic", "/api/check", "/api/blocks", "/api/ai"})        # (/api/ai: without its chats, for who may not use it; /api/alerts: without the address)
# (/api/tools/library is the longer half of the tool table: the shop's own list, but no more of a secret than the table is, and nothing about money is in it)
KEPT = frozenset({"/api/shop", "/api/papers"})         # what is on no list is closed anyway: these are so on purpose, and test_login.py takes it for an answer. (What the shop charges, and its customers)


def _word(req: dict, key: str) -> str:
    v = req.get(key)
    return v.strip().lower() if isinstance(v, str) else ""


def _stop_of(path: str, req: dict) -> dict | None:
    """What of this request stops the machine, written anew with nothing else in it; None when it is anything but a stop."""
    if path == "/api/cmd" and _word(req, "cmd") in ("estop", "motion_stop", "reset"):
        return {"cmd": _word(req, "cmd")}
    if path == "/api/jog" and _word(req, "action") == "cont_stop":
        axis = req.get("axis")
        return {"action": "cont_stop", **({"axis": axis} if isinstance(axis, (str, int)) else {})}
    if path == "/api/classic" and _word(req, "key") == "reset":
        return {"key": "RESET"}
    return None


STOPS = frozenset({"/api/cmd", "/api/jog", "/api/classic"})
SMALL = 4096                # bytes: no stop is longer, and more is not read from somebody who may not run the machine
DRAIN = 32 << 20            # so much of a refused upload is still taken in, so that the browser reads the answer
MOST = 256 << 20            # and more than this is taken from nobody


def need(method: str, path: str) -> int:
    """What a request takes: 0 nothing, LOOK or RUN. What is not listed is RUN."""
    if method == "GET":
        if path in OPEN:
            return 0
        if path in LOOKS or _page_file(path):
            return LOOK
    return 0 if (method, path) == ("POST", "/api/login") else RUN


def _page_file(path: str) -> bool:
    """one of the console's own files, which hold nothing of the shop's"""
    return not path.startswith("/api/") and folders.served(page_files.without_version(path).lstrip("/")) is not None


# ------------------------------------------------------------------ passwords, and the file
COST = {"n": 1 << 15, "r": 8, "p": 3}       # 32 MB and some tenths of a second a try
SHORTEST, LONGEST = 8, 256
HOURS = (2.0, 12.0)         # without use, and in all


def _plain(password: str) -> bytes:
    return unicodedata.normalize("NFKC", password).encode("utf-8", "surrogatepass")


def _scrypt(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    return hashlib.scrypt(_plain(password), salt=salt, n=n, r=r, p=p, maxmem=256 * r * (n + p), dklen=32)


def _record(password: str) -> dict:
    salt = secrets.token_bytes(16)
    return {**COST, "salt": base64.b64encode(salt).decode("ascii"), "hash": base64.b64encode(_scrypt(password, salt, **COST)).decode("ascii")}


def _matches(password: str, rec: dict) -> bool:
    return hmac.compare_digest(_scrypt(password, base64.b64decode(rec["salt"]), rec["n"], rec["r"], rec["p"]), base64.b64decode(rec["hash"]))


def _checked(rec) -> dict:
    """a record of the file, or ValueError"""
    n, r, p = (rec[k] for k in ("n", "r", "p"))
    if not all(type(v) is int for v in (n, r, p)) or not (1 << 14 <= n <= 1 << 18 and n & (n - 1) == 0 and 8 <= r <= 16 and 1 <= p <= 8):
        raise ValueError("cost")
    if len(base64.b64decode(rec["salt"], validate=True)) < 16 or len(base64.b64decode(rec["hash"], validate=True)) != 32:
        raise ValueError("hash")
    return {k: rec[k] for k in ("n", "r", "p", "salt", "hash")}


def why_not(password) -> str:
    """what is wrong with a new password, "" when it will do"""
    if not isinstance(password, str) or len(password) < SHORTEST:
        return f"Take at least {SHORTEST} characters: a few words are easy to type and hard to guess"
    if len(password) > LONGEST:
        return f"Take at most {LONGEST} characters"
    if any(unicodedata.category(c) in ("Cc", "Cs") for c in password):
        return "It has a character in it that can't be typed everywhere"
    if len(set(password)) < 4:
        return "That is too easy to guess"
    return ""


def login_file() -> Path:
    """DP_WEB_LOGIN, else in the home folder of the account the service runs under. Not $HOME: a simulator is started with another one, and the
    command that sets the password has to find the same file."""
    said = os.environ.get("DP_WEB_LOGIN", "").strip()
    if said:
        return Path(said)
    return settings.folder("web", settings.account_home()) / "login.json"


@dataclass(frozen=True)
class Kept:
    """What the file says. set: there is one. broken: why it can't be used: then nobody gets in until a new password is set."""
    set: bool = False
    broken: str = ""
    id: str = ""                    # new with every change: sessions from before end
    run: dict | None = None
    look: dict | None = None
    looking: str = "free"           # free: whoever reaches the page may look; password: only who logs in
    hours: tuple = HOURS
    again: bool = False             # it could not be read just now (no file handles left, say): nothing is known about the file, so it is read again


def _own(path: Path) -> tuple[bytes, str]:
    """The file's bytes, and why it can't be trusted. A file that others can read is closed to them again."""
    fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_CLOEXEC", 0) | getattr(os, "O_NONBLOCK", 0))
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            return b"", "it is not a plain file"
        if hasattr(os, "getuid"):
            if st.st_uid not in (os.getuid(), 0):
                return b"", "it belongs to somebody else"
            if st.st_mode & 0o022:
                return b"", "others can write it"
            if st.st_mode & 0o055 and st.st_uid == os.getuid():
                os.fchmod(fd, 0o600)
                print(f"[convomill-web] login: others could read {path}. That is mended; set a new password, they may have a copy", file=sys.stderr, flush=True)
        return os.read(fd, 20000), ""
    finally:
        os.close(fd)


def read_kept(path: Path) -> Kept:
    try:
        raw, why = _own(path)
        if why:
            return Kept(set=True, broken=why)
        d = json.loads(raw.decode("utf-8"))
        idle, all_ = (float(v) for v in d["hours"])
        if d["looking"] not in ("free", "password") or not 0 < idle <= all_ <= 24 * 366 or not re.fullmatch(r"[0-9a-f]{32}", d["id"]):
            raise ValueError("settings")
        return Kept(True, "", d["id"], _checked(d["run"]), _checked(d["look"]) if d["look"] else None, d["looking"], (idle, all_))
    except OSError as exc:
        if exc.errno in (errno.ENOENT, errno.ENOTDIR):
            return Kept()
        return Kept(set=True, broken=str(exc.strerror or "it can't be read"), again=True)
    except (ValueError, KeyError, TypeError, AttributeError, binascii.Error, RecursionError):
        return Kept(set=True, broken="what is in it makes no sense")


@contextlib.contextmanager
def _alone(folder: Path):
    """One at a time reads the file and writes it anew, also when the command and a console do it at once: neither brings back what the other replaced."""
    try:
        import fcntl
    except ImportError:
        yield
        return
    fd = os.open(folder, os.O_RDONLY | getattr(os, "O_CLOEXEC", 0))
    try:
        with contextlib.suppress(OSError):          # (a home folder on the network may have no locks)
            fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


def write_kept(path: Path, kept: Kept) -> None:
    """A new file in the place of the old one, never half a file, and nobody else's to read at any moment."""
    body = json.dumps({"id": secrets.token_hex(16), "run": kept.run, "look": kept.look, "looking": kept.looking, "hours": list(kept.hours)}, indent=1)
    tmp = path.with_name(f".{path.name}.{secrets.token_hex(6)}")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(body + "\n")
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise


# ------------------------------------------------------------------ guessing
class Tries:
    """How long somebody has to wait before a password is looked at again. Each address: the first few wrong ones are free, then 2 s, 4 s, ... up to
    a minute. The network as a whole: 20 wrong ones at once, then one in 15 s, so that many addresses are no way round it. At the machine itself
    neither counts, only short waits of its own: nobody on the network can lock the owner out there. An address that the password that runs the
    machine came from before has only its own waits, so that a stranger's guessing doesn't keep out who works there. A try is counted before it is
    looked at, so that many at once are no way round it either."""
    FREE, MOST, MOST_HERE, AT_ONCE, EVERY, FORGET = 5, 60.0, 5.0, 20.0, 15.0, 3600.0

    def __init__(self, clock):
        self.clock = clock
        self.lock = threading.Lock()
        self.of: dict[str, list[float]] = {}        # address -> [wrong ones, when the next is looked at, the last]
        self.known: dict[str, None] = {}            # addresses that the right password came from
        self.left, self.at = self.AT_ONCE, clock()

    def ask(self, who: str, here: bool) -> float:
        """Seconds to wait; 0: go on, and it is counted as wrong until right() says otherwise."""
        with self.lock:
            now = self.clock()
            self.left, self.at = min(self.AT_ONCE, self.left + (now - self.at) / self.EVERY), now
            for k in [k for k, v in self.of.items() if now - v[2] > self.FORGET]:
                del self.of[k]
            n, again, _last = self.of.get(who, (0.0, 0.0, 0.0))
            if now < again:
                return again - now
            if not here and who not in self.known:
                if self.left < 1:
                    return (1 - self.left) * self.EVERY
                self.left -= 1
            n += 1
            self.of[who] = [n, now + (min(self.MOST_HERE if here else self.MOST, 2.0 ** min(8.0, n - self.FREE + 1)) if n >= self.FREE else 0.0), now]
            return 0.0

    def right(self, who: str, here: bool, all_forgiven: bool) -> None:
        """That try was right. Only the password that runs the machine wipes the wrong ones before it: with the other one nobody guesses on for free."""
        with self.lock:
            if not here:
                self.left = min(self.AT_ONCE, self.left + 1)
                if all_forgiven:
                    self.known[who] = None
                    if len(self.known) > 200:
                        del self.known[next(iter(self.known))]
            had = self.of.get(who)
            if had and all_forgiven:
                del self.of[who]
            elif had:
                had[0], had[1] = max(0.0, had[0] - 1), 0.0


class Share:
    """Programs out of the catalog, for who only looks: they are worked out one after the other, and for a fifth of the time at the most. The console
    stands still while it works on one (server.py does it under its lock), and a stranger who asks for more and more must not keep it there."""
    REST, LONGEST_REST, PATIENCE = 4.0, 60.0, 5.0       # times as long as it took; s; s

    def __init__(self, clock, sleep=time.sleep):
        self.clock, self.sleep = clock, sleep
        self.lock, self.free_at = threading.Lock(), 0.0

    @contextlib.contextmanager
    def turn(self):
        """with turn() as go: go False: too many are asking, answer that"""
        if not self.lock.acquire(timeout=self.PATIENCE):
            yield False
            return
        try:
            wait = self.free_at - self.clock()
            if wait > self.PATIENCE:
                yield False
                return
            if wait > 0:
                self.sleep(wait)
            began = self.clock()
            try:
                yield True
            finally:
                now = self.clock()
                self.free_at = now + min(self.LONGEST_REST, self.REST * (now - began))
        finally:
            self.lock.release()


# ------------------------------------------------------------------ sessions
@dataclass
class Session:
    level: int
    born: float
    used: float
    of: str                 # Kept.id


def _clock() -> float:
    """seconds that go on while the computer sleeps"""
    try:
        return time.clock_gettime(time.CLOCK_BOOTTIME)
    except (AttributeError, OSError):
        return time.monotonic()


MOST_SESSIONS = 200
NOT_SET = "No password is set for this machine yet: until then it can be watched and stopped, nothing else"
BROKEN = "The file with the password can't be used: set a new one at the machine (server.py --set-password)"


class Login:
    def __init__(self, backend=None, path: Path | None = None, *, clock=_clock):
        """path None: no password can be set (the offline copy, tests): the mock machine and a simulator are open, a real one can only be watched"""
        self.path = path
        self.clock = clock
        self.hardware = Hardware(backend)
        self.tries = Tries(clock)
        self.share = Share(clock)
        self.sessions: dict[bytes, Session] = {}
        self._lock = threading.RLock()
        self._setting = threading.Lock()
        self._hashing = {True: threading.Lock(), False: threading.Lock()}       # one at a time, and one more at the machine: it takes memory
        self._seen: tuple = (None, Kept())
        self._told = -1e9

    # ---- what is set
    def kept(self) -> Kept:
        """The file as it is now: a password set by the command counts at once."""
        if self.path is None:
            return Kept()
        try:
            st = os.stat(self.path, follow_symlinks=False)
            key = (st.st_mtime_ns, st.st_ctime_ns, st.st_size, st.st_ino)
        except OSError:
            key = None                          # not there, or not to be reached: read_kept knows which
        with self._lock:
            if key is None or self._seen[0] != key:
                kept = read_kept(self.path)
                self._seen = (None if kept.again else key, kept)        # what went wrong for a moment is not remembered
            return self._seen[1]

    def change(self, **what) -> None:
        """Write the file with this changed. All sessions end, those of another console with the same file as well."""
        self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        with _alone(self.path.parent):
            old = self.kept()
            base = old if old.set and not old.broken else Kept()
            new = Kept(True, "", "", **{k: what.get(k, getattr(base, k)) for k in ("run", "look", "looking", "hours")})
            if new.run is None:
                raise OSError("the password from before can't be read, so nothing else is changed")
            write_kept(self.path, new)
        with self._lock:
            self.sessions.clear()
            self._seen = (None, Kept())

    # ---- who it is
    def _session(self, h) -> Session | None:
        kept, now = self.kept(), self.clock()
        if not kept.set or kept.broken:
            return None
        with self._lock:
            for token in _tokens(h):
                key = hashlib.sha256(token.encode("utf-8", "surrogatepass")).digest()
                s = self.sessions.get(key)
                if s is None:
                    continue
                if s.of != kept.id or now - s.born >= kept.hours[1] * 3600:
                    del self.sessions[key]
                    continue
                return s
        return None

    def level(self, h) -> int:
        kept = self.kept()
        if not kept.set:
            return LOOK if self.hardware.there() else RUN
        if kept.broken:
            return 0
        s = self._session(h)
        level = LOOK if kept.looking == "free" else 0
        if s is not None:
            idle = self.clock() - s.used >= kept.hours[0] * 3600
            level = max(level, LOOK if idle else s.level)
        return level

    def says(self, h) -> dict:
        kept = self.kept()
        return {"set": kept.set, "real": self.hardware.there(), "may": MAY[self.level(h)], "here": self.path is not None and _at_its_screen(h),
                "looking": kept.looking, "broken": bool(kept.broken), "in": self._session(h) is not None}

    # ---- a request
    def admit(self, h) -> bool:
        """Whether server.py's do_GET or do_POST gets to see this request. If not, it is answered here."""
        h.given, h.told, h.ask_at = None, None, 0.0
        method, path = h.command, h.path.split("?", 1)[0]
        said = str(h.headers.get("Content-Length") or "0").strip()
        if h.headers.get("Transfer-Encoding") or not re.fullmatch(r"[0-9]{1,15}", said) or len(h.headers.get_all("Content-Length") or ()) > 1:
            h.close_connection = True               # nobody could say where the next request begins
            _answer(h, {"ok": False, "message": "Send it with its length"}, 411)
            return False
        n = int(said)
        if method != "POST" and n:
            h.close_connection = True               # it is not read
        try:
            if h._refused(method):
                return False
        except ValueError:                          # an address that is none
            h.close_connection = True
            _answer(h, {"ok": False, "message": "This request came from another web page"}, 403)
            return False
        if method == "POST" and path in STOPS and n <= SMALL:
            h.given = h.rfile.read(n)
            try:
                stop = _stop_of(path, json.loads(h.given))
            except (ValueError, AttributeError, RecursionError):
                stop = None
            if stop:                                # before anything else is asked, whoever it is
                h.given = json.dumps(stop).encode("ascii")
                return True
            if len(h.given) < n:                    # it broke off: nothing but a stop is done with a part of a request
                h.close_connection = True
                return False
        left = 0 if h.given is not None else n if method == "POST" else 0
        if path == "/api/login":
            self._route(h, method, left)
            return False
        level, takes = self.level(h), need(method, path)
        if level >= takes and left:
            if left > MOST:
                h.close_connection = True
                _answer(h, {"ok": False, "message": "That is too much at once"}, 413)
                return False
            h.given = h.rfile.read(left)
            if len(h.given) < left:                 # it broke off
                h.close_connection = True
                return False
            left, level = 0, self.level(h)          # asked again: a body can be held back until long after everybody was logged out
        if level >= takes:
            if method == "POST":
                s = self._session(h)
                if s is not None:
                    s.used = self.clock()
            return True
        if left:
            h.close_connection = True
        if method == "GET" and takes == LOOK and (path in ("", "/", "/run") or path.endswith(".html")):
            _answer(h, None, 302, Location=f"/login.html?then={urllib.parse.quote(path or '/')}")
        elif takes == RUN and method == "GET" and not path.startswith("/api/"):
            _answer(h, {"ok": False, "message": "not found"}, 404)
        else:
            _answer(h, {"ok": False, "login": True, "message": self._why(level)}, 401)
        _drain(h, left)
        return False

    def _why(self, level: int) -> str:
        kept = self.kept()
        return BROKEN if kept.broken else NOT_SET if not kept.set else "Log in for that: without it this page only looks" if level else "Log in first"

    # ---- /api/login
    def _route(self, h, method: str, n: int) -> None:
        if method == "GET":
            return _answer(h, self.says(h))
        if method != "POST" or n > SMALL:
            h.close_connection = True
            _answer(h, {"ok": False, "message": "That is no login"}, 400)
            return _drain(h, n)
        try:
            req = json.loads(h.rfile.read(n) or b"{}")
            action = req.get("action", "login")
        except (ValueError, AttributeError, RecursionError):
            return _answer(h, {"ok": False, "message": "That is no login"}, 400)
        do = {"login": self._enter, "logout": self._leave, "logout_all": self._leave_all, "set": self._set}.get(action if isinstance(action, str) else "")
        try:
            return do(h, req) if do else _answer(h, {"ok": False, "message": "That is no login"}, 400)
        except (OSError, MemoryError, ValueError) as exc:
            if isinstance(exc, (ConnectionError, TimeoutError)):
                raise
            self._log(f"it failed: {type(exc).__name__}")           # never its words: they could hold what was sent
            return _answer(h, {"ok": False, "message": "That did not work: see the messages of the service"}, 500)

    def _try(self, h, password, here: bool, kept: Kept) -> int:
        """The level this password gives, 0 for none; or it has answered already: -1. Slow on purpose, and slower after wrong ones."""
        who = "here" if here else _from(h)
        if not kept.set or kept.broken:
            _answer(h, {"ok": False, "message": BROKEN if kept.broken else "No password is set: there is nothing to log in to" if not self.hardware.there() else NOT_SET, **self.says(h)}, 409)
            return -1
        if not isinstance(password, str) or not 0 < len(password) <= LONGEST:
            _answer(h, {"ok": False, "message": "That is not the password"}, 403)
            return -1
        wait = self.tries.ask(who, here)
        if wait > 0:
            secs = max(1, int(wait + 0.999))
            _answer(h, {"ok": False, "wait": secs, "message": f"Too many wrong ones: wait {secs} s, then try again"}, 429, **{"Retry-After": str(secs)})
            return -1
        with self._hashing[here]:
            run = _matches(password, kept.run)                      # both are always looked at
            look = _matches(password, kept.look) if kept.look else False
        level = RUN if run else LOOK if look else 0
        if level:
            self.tries.right(who, here, level == RUN)
        else:
            self._log(f"a wrong password from {'this computer' if here else who}", seldom=True)
        return level

    def _enter(self, h, req: dict) -> None:
        here, kept = self.path is not None and _at_its_screen(h), self.kept()
        level = self._try(h, req.get("password"), here, kept)
        if level < 0:
            return None
        if not level:
            return _answer(h, {"ok": False, "message": "That is not the password"}, 403)
        self._log(f"{'this computer' if here else _from(h)} may {'run the machine' if level == RUN else 'look'} now")
        return self._let_in(h, level, kept)

    def _let_in(self, h, level: int, kept: Kept) -> None:
        """kept: what the password was held against. If it was changed in the meantime, this login has ended before it began."""
        now, token = self.clock(), secrets.token_urlsafe(32)
        with self._lock:
            self._forget(h)
            old = sorted(self.sessions, key=lambda k: (self.sessions[k].level, self.sessions[k].used))         # who only looks goes first
            for k in old[:max(0, len(old) - MOST_SESSIONS + 1)]:
                del self.sessions[k]
            self.sessions[hashlib.sha256(token.encode("ascii")).digest()] = Session(level, now, now, kept.id)
        _answer(h, {"ok": True, "message": "Logged in" if level == RUN else "Logged in: this password only lets you look", **self.says(h), "may": MAY[level], "in": True},
                cookie=(token, int(kept.hours[1] * 3600)))

    def _forget(self, h) -> None:
        with self._lock:
            for token in _tokens(h):
                self.sessions.pop(hashlib.sha256(token.encode("utf-8", "surrogatepass")).digest(), None)

    def _leave(self, h, _req: dict) -> None:
        self._forget(h)
        _answer(h, {"ok": True, "message": "Logged out", **self.says(h)}, cookie=("", 0))

    def _leave_all(self, h, _req: dict) -> None:
        s = self._session(h)
        if s is None or self.level(h) < RUN:
            return _answer(h, {"ok": False, "login": True, "message": self._why(self.level(h))}, 401)
        with self._lock:
            self.sessions.clear()
        with self._setting:
            self.change()                           # a new id in the file: another console that uses it ends its logins too
        self._log("everybody is logged out")
        return _answer(h, {"ok": True, "message": "Everybody is logged out", **self.says(h)}, cookie=("", 0))

    def _set(self, h, req: dict) -> None:
        if self.path is None or not _at_its_screen(h):
            return _answer(h, {"ok": False, "message": "A password is set at the machine itself only: there with server.py --set-password, or in a browser on its own screen"}, 403)
        with self._setting:
            kept = self.kept()
            if kept.broken:
                return _answer(h, {"ok": False, "message": BROKEN}, 409)
            why = why_not(req.get("password"))
            if why:
                return _answer(h, {"ok": False, "message": why}, 400)
            if kept.set:
                level = self._try(h, req.get("old"), True, kept)
                if level < 0:
                    return None
                if level < RUN:
                    return _answer(h, {"ok": False, "message": "The password from before is not that one"}, 403)
            with self._hashing[True]:
                if kept.look and _matches(req["password"], kept.look):
                    return _answer(h, {"ok": False, "message": "That one is the password for looking: take another"}, 400)
                run = _record(req["password"])
            looking = req.get("looking") if req.get("looking") in ("free", "password") else kept.looking
            self.change(run=run, looking=looking)
        self._log("a new password was set at this computer")
        return self._let_in(h, RUN, self.kept())

    # ---- the console's own messages
    def _log(self, text: str, seldom: bool = False) -> None:
        if seldom and self.clock() - self._told < 10:
            return
        if seldom:
            self._told = self.clock()
        print(f"[convomill-web] login: {text}", file=sys.stderr, flush=True)

    def at_start(self, host: str) -> list[str]:
        """What the service says about it when it starts."""
        kept, alone = self.kept(), _loopback(host) or host == "localhost"
        out = [f"login: {BROKEN[0].lower() + BROKEN[1:]}: {self.path}, {kept.broken}" if kept.broken
               else f"login: a password is set ({self.path}), looking is {'free' if kept.looking == 'free' else 'only for who logs in'}" if kept.set
               else "login: no password is set. This machine can be watched and stopped, nothing else, until one is: server.py --set-password, or the page on this computer" if self.hardware.there()
               else "login: none, this is a simulated machine"]
        if not kept.set and self.hardware.in_doubt():
            out.append("this configuration calls itself a simulator, but it loads something that is not known here to move nothing: so it counts as a real machine, and works once a password is set")
        if not alone:
            out.append("others on the network can reach this, and whoever does can use this simulated machine" if not kept.set and not self.hardware.there()
                       else "others on the network can reach this over plain HTTP: whoever listens there can read the password when it is typed (README: put HTTPS in front)")
        return out


# ------------------------------------------------------------------ one request: its cookie, where it is from, the answer
def _cookie(h) -> str:
    """The cookie's name: a browser gives the cookies of a host to all its ports."""
    port = getattr(getattr(h, "server", None), "server_port", "")
    return f"mill_login_{port}"


def _tokens(h) -> list[str]:
    name = _cookie(h) + "="
    parts = [q.strip() for q in str(h.headers.get("Cookie") or "").split(";")]
    return [q[len(name):] for q in parts if q.startswith(name) and len(q) < 200][:5]


def _https(h) -> bool:
    return str(h.headers.get("X-Forwarded-Proto") or "").split(",")[-1].strip().lower() == "https"


def _answer(h, obj, code: int = 200, cookie: tuple[str, int] | None = None, **headers) -> None:
    body = b"" if obj is None else json.dumps(obj).encode("utf-8")
    h.send_response(code)
    for k, v in {"Content-Type": "application/json", "Content-Length": str(len(body)), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", **headers}.items():
        h.send_header(k, v)
    if cookie is not None:
        h.send_header("Set-Cookie", f"{_cookie(h)}={cookie[0]}; Path=/; Max-Age={cookie[1]}; HttpOnly; SameSite=Strict{'; Secure' if _https(h) else ''}")
    if h.close_connection:
        h.send_header("Connection", "close")
    h.end_headers()
    if h.command != "HEAD":
        h.wfile.write(body)


def _drain(h, n: int) -> None:
    """Take in the rest of what was refused, so that the answer isn't lost with the connection; not for long, and nothing is kept."""
    if not n:
        return
    end = time.monotonic() + 10
    try:
        h.wfile.flush()
        h.connection.settimeout(3)
        n = min(n, DRAIN)
        while n > 0 and time.monotonic() < end:
            got = h.rfile.read1(min(n, 1 << 16))
            if not got:
                break
            n -= len(got)
    except OSError:
        pass


def _loopback(addr: str) -> bool:
    try:
        ip = ipaddress.ip_address(addr)
    except ValueError:
        return False
    return ip.is_loopback or bool(getattr(ip, "ipv4_mapped", None) and ip.ipv4_mapped.is_loopback)


PASSED_ON = ("Forwarded", "X-Forwarded-For", "X-Forwarded-Host", "X-Forwarded-Proto", "X-Forwarded-Server", "X-Real-Ip", "Via", "Cf-Connecting-Ip", "True-Client-Ip", "X-Client-Ip", "X-Cluster-Client-Ip")


def _here(h) -> bool:
    """Whether this comes from this very computer and the account the service runs under.
    A proxy or a tunnel on this computer connects from 127.0.0.1 too, for anybody: so the address is not enough.
    The connection has to belong to a program of the account the service runs under (a proxy has one of its own), and nothing may say that it was
    passed on. What can't be told is not here."""
    peer = h.client_address
    if not (_loopback(str(peer[0])) and all(h.headers.get(k) is None for k in PASSED_ON)):
        return False
    host = str(h.headers.get("Host") or "").strip().lower()
    host = host[1:].split("]")[0] if host.startswith("[") else host.rsplit(":", 1)[0] if host.count(":") == 1 else host
    if host != "localhost" and not _loopback(host):
        return False
    try:
        return os.getuid() != 0 and _other_end(peer, h.connection.getsockname())[0] == os.getuid()
    except (OSError, ValueError, AttributeError, IndexError):
        return False


BROWSER = re.compile(r"firefox|librewolf|chrom|msedge|brave|opera|vivaldi|webkit|webengine|epiphany|falkon", re.I)


def _at_its_screen(h) -> bool:
    """Whether somebody sits at the machine's own computer: only there a password can be set, and nobody on the network can use up the tries. It is
    _here(), and the program at the other end is a browser. A tunnel that somebody started under the same account (ssh -R, socat) looks like one in all
    else, and brings in anybody."""
    return _here(h) and _is_browser(h)


def _is_browser(h) -> bool:
    try:
        end = f"socket:[{_other_end(h.client_address, h.connection.getsockname())[1]}]"
        names = [os.path.basename(os.readlink(p / "exe")) for p in Path("/proc").iterdir() if p.name.isdigit() and end in _open_files(p)]
        return bool(names) and all(BROWSER.search(n) for n in names)
    except (OSError, ValueError, AttributeError, IndexError):
        return False


def _open_files(process: Path) -> set[str]:
    found = set()
    try:
        for fd in os.listdir(process / "fd"):
            try:
                found.add(os.readlink(process / "fd" / fd))
            except OSError:
                pass                        # closed meanwhile
    except OSError:
        pass                                # somebody else's
    return found


def _other_end(peer, own) -> tuple[int | None, str]:
    """the account of the program at the other end of a connection inside this computer, and the number of its socket, as Linux knows them"""
    def mark(addr) -> str:
        raw = socket.inet_aton(addr[0])
        return f"{(raw[::-1] if sys.byteorder == 'little' else raw).hex().upper()}:{addr[1]:04X}"
    want = [mark(peer), mark(own)]
    for line in Path("/proc/net/tcp").read_text(encoding="ascii").splitlines()[1:]:
        part = line.split()
        if part[1:3] == want:
            return int(part[7]), part[9]
    return None, ""


def _from(h) -> str:
    """The address whose tries are counted together. Behind a proxy on this computer: the one that it names last (that word is the proxy's
    own, those before it are the visitor's). An IPv6 visitor has a whole network of addresses: they are one."""
    addr = str(h.client_address[0])
    if _loopback(addr):
        last = str(h.headers.get("X-Forwarded-For") or "").split(",")[-1].strip()
        addr = last or addr
    return visitor(addr) or str(h.client_address[0])


def visitor(addr: str) -> str:
    """whose address this is, "" when it is none"""
    try:
        ip = ipaddress.ip_address(addr)
        return str(ip) if ip.version == 4 else str(ipaddress.ip_network((ip, 64), strict=False))
    except ValueError:
        return ""


class Gate:
    """For server.py's Handler, before BaseHTTPRequestHandler: no do_... of any kind is reached without admit(). The offline copy calls do_GET
    and do_POST itself, without a connection: there is nobody to keep out."""
    login: Login | None = None
    given: bytes | None = None      # the request's body, when it was read here
    told: tuple | None = None
    ask_at = 0.0
    timeout = 60                    # s without a byte while one is waited for: then the connection ends
    to_send = 1800                  # s for all of an answer: a long program goes to a phone far from the access point, too

    def handle_one_request(self) -> None:
        self._busy(False)
        self.connection.settimeout(self.timeout)
        super().handle_one_request()

    def parse_request(self) -> bool:
        ok = bool(super().parse_request() and self.login.admit(self))
        if ok:
            self._busy(True)
            self.connection.settimeout(self.to_send)
        return ok

    def _busy(self, yes: bool) -> None:
        tell = getattr(self.server, "busy", None)           # (connections.py)
        if tell:
            tell(self.connection, yes)

    def _may(self) -> int:
        if self.login is None or not getattr(self, "server", None):
            return RUN
        try:
            return self.login.level(self)
        except Exception:  # noqa: BLE001  a stop is answered whatever happens
            return 0

    def may_run(self) -> bool:
        return self._may() == RUN

    def may_keep(self) -> bool:
        """May put in or change what is worth money (an API key, its limit): who may run the machine, and has logged in or, without a password, sits at this computer."""
        if self.login is None or not getattr(self, "server", None):
            return True
        return self.may_run() and (self.login.kept().set or _here(self))

    def turn(self):
        """with self.turn() as go: before a program is worked out only to be shown (Share). Who may run the machine does not wait."""
        return contextlib.nullcontext(True) if self.may_run() else self.login.share.turn()

    def for_them(self, res):
        """An answer without the machine's state in it, for who may stop it but not look."""
        return res if self._may() >= LOOK or not isinstance(res, dict) else {k: res[k] for k in ("ok", "message") if k in res}

    def login_ended(self) -> bool:
        """In the stream of states, now and then: tells the page when who it is has changed. True: it may not look any more, and the stream ends."""
        now = time.monotonic()
        if self.login is None or now < self.ask_at:
            return False
        self.ask_at = now + 1.0
        level, kept = self.login.level(self), self.login.kept()
        if (level, kept.id, kept.broken) == self.told:
            return False
        first, self.told = self.told is None, (level, kept.id, kept.broken)
        if not first or kept.set or level < RUN:
            self.wfile.write(b"event: login\ndata: " + json.dumps(self.login.says(self)).encode("utf-8") + b"\n\n")
            self.wfile.flush()
        if level < LOOK:
            self.close_connection = True
        return level < LOOK


# ------------------------------------------------------------------ the commands
HTTP_WARNING = ("Without HTTPS the password can be read by whoever listens on the network, when it is typed on another computer.\n"
                "Take one that you use nowhere else. The README says how to put HTTPS in front.")


def add_options(ap) -> None:
    g = ap.add_argument_group("the login (done, then it ends; a service that runs takes it at once)")
    g.add_argument("--login", action="store_true", help="say what is set, and where it is kept")
    g.add_argument("--set-password", action="store_true", help="set, change or reset the password that runs the machine (asks for it)")
    g.add_argument("--set-look-password", action="store_true", help="a second password that only lets somebody look (asks for it)")
    g.add_argument("--looking", choices=("free", "password"), help="whether looking needs a password as well")
    g.add_argument("--login-hours", nargs=2, type=float, metavar=("IDLE", "ALL"), help=f"how long a login lasts: hours without use, and in all (now {HOURS[0]:g} {HOURS[1]:g} unless set)")
    g.add_argument("--log-out-everybody", action="store_true", help="end every login")
    g.add_argument("--remove-password", action="store_true", help="no password any more: a real machine can then only be watched and stopped")


def _ask_password(what: str) -> str:
    if not sys.stdin.isatty():
        return sys.stdin.readline().rstrip("\r\n")              # from a script; never as an argument, which every user of the computer can see
    import getpass
    first = getpass.getpass(f"{what}: ")
    if first != getpass.getpass("Once more: "):
        raise ValueError("The two are not the same: nothing was changed")
    return first


def commands(args, path: Path) -> int | None:
    """Do what the options ask for. None: they ask for nothing of the login, and the service starts."""
    if not any((args.login, args.set_password, args.set_look_password, args.looking, args.login_hours, args.log_out_everybody, args.remove_password)):
        return None
    at = Login(None, path)
    kept = at.kept()
    try:
        if args.remove_password:
            path.unlink(missing_ok=True)
            print("No password any more. A real machine can now only be watched and stopped; a simulated one is open to whoever reaches it.")
            return 0
        if not (kept.set and not kept.broken) and not (args.set_password or args.login):
            raise ValueError("Set the password that runs the machine first: --set-password")
        if args.set_password or args.set_look_password:
            word = _ask_password("New password to run the machine" if args.set_password else "New password to look")
            why = why_not(word)
            other = kept.look if args.set_password else kept.run
            if not why and other and not kept.broken and _matches(word, other):
                why = "That is the other password: take another"
            if why:
                raise ValueError(why)
            at.change(**({"run": _record(word)} if args.set_password else {"look": _record(word), "looking": "password"}))
            print("The password is set, and every login from before has ended.\n" + HTTP_WARNING)
        if args.login_hours:
            idle, all_ = args.login_hours
            if not 0 < idle <= all_ <= 24 * 366:
                raise ValueError("The hours without use can't be more than the hours in all")
            at.change(hours=(idle, all_))
        if args.looking:
            at.change(looking=args.looking)
        if args.log_out_everybody:
            at.change()
            print("Every login has ended.")
    except (ValueError, OSError, EOFError, KeyboardInterrupt) as exc:
        print(f"\nNothing was set: {exc}" if isinstance(exc, (EOFError, KeyboardInterrupt)) else exc, file=sys.stderr)
        return 1
    kept = at.kept()
    print(f"File: {path}\n" + ("No password is set." if not kept.set else f"It can't be used: {kept.broken}." if kept.broken else
          f"Running the machine takes the password. Looking is {'free for whoever reaches the page' if kept.looking == 'free' else 'only for who logs in'}"
          f"{', with a password of its own' if kept.look else ''}. A login ends after {kept.hours[0]:g} h without use, and after {kept.hours[1]:g} h in all."))
    return 0
