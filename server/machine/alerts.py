"""The machine calls the operator when it needs somebody: it waits for a tool or for the clamps, a program is done, or it stopped with a fault.

The service decides, not a page: a call goes out also when no page is open. Two parts:

  look(was, at, soon) -> (now, calls)   what a moment of the machine is worth a call. No clock, no files, no machine in it (test_alerts.py)
  Alerts(console)                       makes the moments out of what the console knows, keeps the settings, has the call that stands
                                        for the pages (state key "call"), and sends it to the shop's own address

Once each: a wait is called when it began, never again while it lasts. And not what somebody does at the machine right then:
  - a change or a stop that comes within GRACE seconds after a start is called only when it still waits after them: who pressed Start stands there
  - after Stop, Reset or Power off on the console nothing is said of what comes of it, until the program goes on
  - a run that ended without an error message and without anybody here ending it was ended at the machine's own buttons: LinuxCNC says why
    when it stops by itself
  - an E-stop is called also when it was pressed on a page: everybody on the network may press that one. The page it was pressed on keeps quiet
And one net under all of it: a run that has stood still for STILL seconds, whatever for (a spindle that does not come up to speed, a pause button at
the machine that somebody forgot, a stop that is not in the program's text), is called, unless somebody stopped it here or runs it line by line.
A run in the air (air_run.py) waits for its tools and stops as a cut does. It has a log of its own, and its end says that nothing is cut yet.

The address is the shop's own (page/run/next_alerts.js, "Call me"). Nothing is set at first and nothing is sent without one. What goes out is the
short text and one word for what it is. It may hold a secret: it is in a file of the owner's alone, in no log, and no page gets it back, only its
host, and that only who may run the machine. Sent from a thread of its own: 5 s for each wait, 10 s in all, one try and one more, no redirects.

  GET  /api/alerts    {soon, set, host, way, last: how the last one went, can: "" or why no address can be called here}
  POST /api/alerts    {"action": "address", "url", "way": "text" | "json"} ("" takes it away) | {"action": "soon", "minutes"} | {"action": "try"} | {"action": "seen", "n"}
"""
from __future__ import annotations

import collections
import http.client
import json
import math
import os
import queue
import re
import secrets
import socket
import sys
import threading
import time
import urllib.parse
from bisect import bisect_left
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Callable

try:
    import ssl
except ImportError:                 # the online copy's Python has none, and calls no address
    ssl = None

SETTLE = 0.5            # s a wait has to last before it is one
GRACE = 30.0            # s after a start in which nobody is called for a wait: who pressed it stands there
CHANGER = 120.0         # s that a tool changer may take before somebody is called
STILL = 120.0           # s without a move in the middle of a run, for no reason that is known here
LOST = 10.0             # s without a word from LinuxCNC in the middle of a run
FAULT = 3.0             # s between an error message and the end of a run that belongs to it
PRESSED = 3.0           # s after which a Stop that did not stop anything is forgotten
OLD = 600.0             # s: a run that ended while the console was away is worth a call when it is not longer ago
SOON = (0, 2, 5, 10)    # minutes before, to choose from
NEVER = float("-inf")


# ------------------------------------------------------------------ what is worth a call
@dataclass(frozen=True)
class Call:
    kind: str           # tool | clamps | turn | stop | done | fault | estop | soon
    text: str


@dataclass(frozen=True)
class Moment:
    """The machine at one moment."""
    t: float                        # seconds that only go forward
    linked: bool = True             # LinuxCNC answers
    run: int = 0                    # the run under way (its id in run_log.py), 0: none
    name: str = ""                  # its program
    on: bool = False                # it goes, or stands in its middle
    held: bool = False              # it stands: a stop in the program, or somebody's
    change: int | None = None       # it waits for this tool, 0: for an empty spindle
    stop: str = ""                  # it stands at a stop that is in the program: "clamps", "turn" or "stop"; "held": it stands, and what the program says there is not known
    line: int = 0                   # the line LinuxCNC is on
    steps: bool = False             # one line at a time: somebody presses for each
    changer: bool = False           # the machine changes tools itself
    faults: int = 0                 # error messages so far
    pressed: tuple = ()             # on the console since the last look: start, stop, reset, estop, power
    ended: dict | None = None       # the last run that ended: its row of the log, and recent: just now
    place: tuple = ()               # where the tool is, inches; (): not known
    air: bool = False               # a run in the air
    left: tuple | None = None       # (seconds until somebody is needed, "tool" | "clamps" | "stop" | "end", which: the tool or the line)


@dataclass(frozen=True)
class Watch:
    """What is remembered from one look to the next."""
    first: bool = True              # nothing was looked at yet
    run: int = 0                    # the run that is followed
    name: str = ""
    on: bool = False
    going: bool = False
    went: float = NEVER             # when it was last started or went on
    what: str = ""                  # what it waits for, and since when
    since: float = 0.0
    told: str = ""                  # the wait that was called: "RUN what LINE"
    stands: str = ""                # what the last call is about, as long as it is so: wait | soon | end
    hand: float | None = None       # somebody stopped it here, and it has not gone on since
    faults: int = 0
    fault_at: float = NEVER
    page_stop: float = NEVER        # when E-stop was pressed on a page
    lost: float | None = None       # not a word from LinuxCNC since
    closed: int = 0                 # the last run whose end was looked at
    far: tuple = ()                 # what will be needed, while it was still far away
    air: bool = False               # the run that is followed is one in the air
    rests: tuple = ()               # (since when, line, place) it has not moved


def long_time(minutes: float) -> str:
    """as the page says it (longTime in planner/read-program/next_steps.js)"""
    m = float(minutes or 0)
    if m < 1:
        return f"{max(1, math.floor(m * 60 + 0.5))} seconds"
    whole = math.floor(m + 0.5)
    if m < 90:
        return f"{whole} minute{'' if whole == 1 else 's'}"
    return f"{whole // 60} h {whole % 60} min"


def _ends(w: Watch, at: Moment) -> Call | None:
    """the run that was followed has ended: what is said of it"""
    row, name = at.ended, w.name or "The program"
    if not row or row.get("id") != w.run or w.run == w.closed:
        return None
    where = f", at T{row['tool']}" if row.get("tool") else ""
    how = row.get("ended")
    if how == "lost":
        return Call("fault", f"{name} has ended while the console was off. Look at how") if row.get("recent") else None
    if w.hand is not None:
        return None
    if how == "finished" and w.air:
        return Call("done", f"{name} went through in the air. Nothing is cut yet")
    if how == "finished":
        return Call("done", f"{name} is done, {long_time(row.get('cut') or 0)}")
    if how == "estop":
        return Call("estop", f"{'Somebody pressed E-stop on a page' if at.t - w.page_stop < 5 else 'E-stop'} while {name} was running{where}")
    if at.t - w.fault_at < FAULT:
        return Call("fault", f"{name} stopped with a fault{where}")
    return Call("fault", f"The power went off while {name} was running{where}") if how == "off" else None


def _needs(w: Watch, at: Moment, tool: Callable[[int], str]) -> Call:
    name = at.name or "The program"
    if at.change is not None:
        if at.changer:
            return Call("tool", f"It still waits for {tool(at.change) if at.change else 'the tool to be out'}. Look at the changer")
        return Call("tool", f"Put in {tool(at.change)}" if at.change else "Take the tool out")
    if w.what == "still":
        return Call("stop", f"{name} has stood still for {long_time(STILL / 60)}. Look at it")
    if at.stop == "held":
        return Call("stop", f"{name} stands still and waits for you")
    if at.stop == "turn":
        return Call("turn", f"Turn the part, {name} waits for it")
    return Call("clamps", f"Move the clamps, {name} waits for it") if at.stop == "clamps" else Call("stop", f"{name} waits for you, its program stops here")


def _soon(at: Moment, minutes: int) -> Call:
    _secs, what, which = at.left
    name, when = at.name or "The program", f"in about {minutes} minute{'' if minutes == 1 else 's'}"
    return Call("soon", {"tool": f"T{which} {when}", "clamps": f"The clamps are to be moved {when}", "turn": f"The part is to be turned {when}", "end": f"{name} is done {when}"}.get(what, f"{name} stops for you {when}"))


def look(w: Watch, at: Moment, soon: int = 0, tool: Callable[[int], str] = lambda n: f"T{n}") -> tuple[Watch, list[Call]]:
    """One look at the machine: what is remembered now, and what somebody is to be called for. soon: also so many minutes before, 0: not."""
    if not at.linked:
        lost = at.t if w.lost is None else w.lost
        gone = w.on and w.hand is None and w.run != w.closed and at.t - lost >= LOST
        now = replace(w, lost=lost, **({"closed": w.run, "stands": "end"} if gone else {}))
        return now, [Call("fault", f"The console has lost the machine while {w.name or 'a program'} was running. Look at it")] if gone else []
    calls: list[Call] = []
    going = at.on and at.change is None and not at.held
    began = at.on and not w.on
    went = at.t if not w.first and (began or (going and not w.going)) else w.went

    hand = w.hand
    if set(at.pressed) & {"stop", "reset", "power"}:
        hand = at.t
    if "start" in at.pressed or (began and not w.first) or (hand is not None and going and (not w.going or at.t - hand > PRESSED)):
        hand = None
    now = replace(w, first=False, on=at.on, going=going, went=went, hand=hand, lost=None, faults=at.faults,
                  fault_at=at.t if at.faults != w.faults and not w.first else w.fault_at, page_stop=at.t if "estop" in at.pressed else w.page_stop)

    if w.run and at.run != w.run:                   # it has ended
        end = _ends(now, at)
        now = replace(now, run=0, closed=w.run, what="", told="", far=(), stands="end" if end else "")
        calls += [end] if end else []
    elif w.first and not at.run and at.ended and at.ended.get("recent") and at.ended["id"] > w.closed:         # it ended while the console was away
        end = _ends(replace(now, run=at.ended["id"], name=at.name), at)
        now = replace(now, closed=at.ended["id"], stands="end" if end else w.stands)
        calls += [end] if end else []
    if at.run and at.run != now.run:                # another one began, or one that was ended to measure a tool goes on
        now = replace(now, run=at.run, what="", far=(), stands=now.stands if w.first else "", closed=0 if now.closed == at.run else now.closed)
    if at.run:
        now = replace(now, name=at.name, air=at.air)

    what = f"tool {at.change}" if at.on and at.change is not None else at.stop if at.on and at.held and at.stop and not at.steps else ""
    if at.on and not what and not at.steps and at.place:
        same = now.rests and now.rests[1] == at.line and math.dist(now.rests[2], at.place) < 0.002          # (a drive that holds its place trembles)
        now = replace(now, rests=now.rests if same else (at.t, at.line, at.place))
        what = "still" if at.t - now.rests[0] >= STILL else ""
    else:
        now = replace(now, rests=())
    if w.first and not (what and w.told == f"{at.run} {what} {at.line}"):                 # nothing that was called before the console was started again lasts
        now = replace(now, told="", stands="end" if now.stands == "end" and not at.run else "")
    if what != now.what:
        now = replace(now, what=what, since=at.t, **({} if w.first else {"told": "", "stands": ""}))
    if what and not now.told and now.hand is None and at.t >= max(now.since + (CHANGER if at.changer and at.change is not None else SETTLE), now.went + GRACE):
        calls.append(_needs(now, at, tool))
        now = replace(now, told=f"{at.run} {what} {at.line}", stands="wait")

    if soon and going and now.hand is None and not at.steps and at.left:
        secs, which = at.left[0], at.left[1:]
        if secs > soon * 60 + 30:
            now = replace(now, far=which)
        elif now.far == which and secs <= soon * 60:
            now = replace(now, far=(), stands="soon")
            calls.append(_soon(at, soon))
    return now, calls


# ------------------------------------------------------------------ the shop's own address
MOST_WAIT, MOST_ALL, AGAIN = 5.0, 10.0, 2.0     # s: for each wait, for one try, between the two
LONGEST = 200                                   # letters of a text


def clean(text: str) -> str:
    return re.sub(r"\s+", " ", "".join(c if c.isprintable() else " " for c in str(text))).strip()[:LONGEST]


def read_address(url) -> tuple[str, str]:
    """(the address, what is wrong with it)"""
    url = url.strip() if isinstance(url, str) else ""
    if len(url) > 2000 or not re.fullmatch(r"[!-~]+", url) or any(c in url for c in "\\<>\"^`{|}"):
        return "", "That is no address: it begins with https:// or http://, and has no spaces in it"
    try:
        q = urllib.parse.urlsplit(url)
        host, port = q.hostname, q.port
    except ValueError:
        return "", "That is no address"
    if q.scheme.lower() not in ("http", "https"):
        return "", "An address begins with https:// or http://"
    if not host or port == 0 or not re.fullmatch(r"[A-Za-z0-9.\-_]+|[0-9A-Fa-f:.]+", host):
        return "", "There is no computer named in that address"
    if q.username is not None or q.password is not None:
        return "", "An address with a name and a password before the @ is not taken"
    return url, ""


def body_of(way: str, text: str, kind: str) -> tuple[bytes, str]:
    """Plain text is the text and nothing else. JSON has it under the three names that services look for, and what kind of call it is"""
    if way == "json":
        return json.dumps({"message": text, "text": text, "content": text, "kind": kind}).encode("ascii"), "application/json"
    return text.encode("utf-8"), "text/plain; charset=utf-8"


def post(url: str, way: str, text: str, kind: str) -> tuple[str, bool]:
    """One try: ("" when it got there, else the reason; whether another try is worth it). Nothing of the address and nothing of the answer is in the reason."""
    q = urllib.parse.urlsplit(url)
    body, ctype = body_of(way, clean(text), kind)
    late = threading.Event()
    conn = (http.client.HTTPSConnection if q.scheme.lower() == "https" else http.client.HTTPConnection)(q.hostname, q.port, timeout=MOST_WAIT)

    def cut() -> None:                  # it dribbles: every wait is short, and all of them together are not
        late.set()
        s = conn.sock
        if s is not None:
            try:
                s.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
    timer = threading.Timer(MOST_ALL, cut)
    timer.daemon = True
    timer.start()
    try:
        conn.connect()
        if late.is_set():
            raise TimeoutError
        conn.request("POST", (q.path or "/") + (f"?{q.query}" if q.query else ""), body, {"Content-Type": ctype, "User-Agent": "mill-console", "Connection": "close"})
        code = conn.getresponse().status
    except ssl.SSLCertVerificationError:
        return "its certificate is not one that this computer knows", False
    except ssl.SSLError:
        return "no answer in time" if late.is_set() else "no secure connection came about", True
    except socket.gaierror:
        return "there is no such computer, or no network", True
    except TimeoutError:
        return "no answer in time", True
    except ConnectionRefusedError:
        return "nothing answers there", True
    except (OSError, http.client.HTTPException, ValueError):
        return "no answer in time" if late.is_set() else "the connection broke off", True
    finally:
        timer.cancel()
        conn.close()
    if 200 <= code < 300:
        return "", False
    if 300 <= code < 400:
        return "it sends on to another address, and that is not followed: type that one", False
    return {401: "it wants a login", 403: "it does not let this in", 404: "there is nothing at that address", 405: "it does not take this", 413: "it does not take this",
            429: "it takes no more just now"}.get(code, f"it answered with error {code}"), code >= 500


class Sender:
    """Sends one after the other in a thread of its own, which is there only once there is something to send."""

    def __init__(self, told: Callable[[str], None] = lambda why: None):
        self.jobs: queue.Queue = queue.Queue(maxsize=20)
        self.told = told                # "" or why the last one did not get there
        self._thread: threading.Thread | None = None
        self._lock = threading.Lock()

    def send(self, hook: dict, text: str, kind: str, done: Callable[[str], None] | None = None) -> bool:
        try:
            self.jobs.put_nowait((time.monotonic(), dict(hook), text, kind, done))
        except queue.Full:
            return False
        with self._lock:
            if self._thread is None:
                self._thread = threading.Thread(target=self._run, name="alerts", daemon=True)
                self._thread.start()
        return True

    def _run(self) -> None:
        while True:
            when, hook, text, kind, done = self.jobs.get()
            why = "it came too late"
            try:
                if time.monotonic() - when < 120:       # (what was wanted two minutes ago may be done by now)
                    why, again = post(hook["url"], hook["way"], text, kind)
                    if why and again:
                        time.sleep(AGAIN)
                        why, _ = post(hook["url"], hook["way"], text, kind)
            except Exception as exc:  # noqa: BLE001  whatever it is, the next one is sent. Its words could hold the address
                why = f"it failed ({type(exc).__name__})"
            try:
                self.told(why)
                if done:
                    done(why)
            except Exception as exc:  # noqa: BLE001
                print(f"[alerts] {type(exc).__name__}", file=sys.stderr)


# ------------------------------------------------------------------ what lies ahead in a program
_STOP = re.compile(r"(?<![A-Z_<#])M0*(0|1|60)(?![\d.])", re.I)
_TURN = re.compile(r"\bturn the part\b", re.I)            # (a program for the whole part stops where it is turned over: planner/sides/part_whole_text.js)
_CLAMPS = re.compile(r"clamps (?:at|go to) the second places", re.I)


@dataclass(frozen=True)
class Ahead:
    """A program's waits and how far they are, worked out once for each program and beside the console's work."""
    version: int = -1
    known: bool = False                 # its text is there
    stops: tuple = ()                   # ((line, "clamps" | "turn" | "stop", only with M1 switched on), ...)
    waits: tuple = ()                   # ((the move it comes before, "tool" | "clamps" | "stop" | "end", the tool or the line, only with M1), ...)
    at: list = field(default_factory=list)      # seconds from the top at which each move begins, as programmed, and the end


def stops_of(gcode: str) -> tuple:
    out, line, seen = [], 1, 0
    for m in _STOP.finditer(gcode):
        before = re.sub(r"\([^)]*\)", "", gcode[gcode.rfind("\n", 0, m.start()) + 1:m.start()])
        if "(" in before or ";" in before:
            continue                            # it is in a comment
        line += gcode.count("\n", seen, m.start())
        seen = m.start()
        out.append((line, "clamps" if _CLAMPS.search(gcode[max(0, m.start() - 1200):m.start()]) else "turn" if _TURN.search(gcode[max(0, m.start() - 300):m.start()]) else "stop", m[1] == "1"))
    return tuple(out)


def ahead_of(version: int, segs, gcode: str, changes, speeds) -> Ahead:
    """changes: [(line, tool), ...]; speeds: inches a second for each move"""
    stops = stops_of(gcode)
    at = [0.0]
    for s, v in zip(segs, speeds):
        long = math.dist((s.x0, s.y0, s.z0), (s.x1, s.y1, s.z1))
        at.append(at[-1] + (long / v if long > 1e-6 and v > 0 else 0.0))
    first = lambda ln: bisect_left(segs, ln, key=lambda q: int(q.line))  # noqa: E731
    waits, tool = [], None
    for ln, t in changes:
        if t != tool:                       # (the one that is in is not asked for)
            waits.append((first(ln), "tool", t, False))
        tool = t
    waits += [(first(ln), kind, ln, optional) for ln, kind, optional in stops]
    return Ahead(version, bool(gcode.strip()), stops, (*sorted(waits, key=lambda q: q[0]), (len(segs), "end", 0, False)), at)


# ------------------------------------------------------------------ the console's part
class Alerts:
    def __init__(self, app):
        self.app = app
        self.watch = Watch()
        self.call: dict | None = None           # {n, kind, text, at: s since 1970}, as long as it stands
        self.last: dict | None = None           # how the last one went to the address: {ok, why, at}
        self.sender = Sender(self._went)
        self._pressed: collections.deque = collections.deque(maxlen=20)
        self._settings: Path | None = None
        self._memory: Path | None = None
        self._kept: dict = {}                   # {url, way, soon}
        self._ahead = Ahead()
        self._making = -1
        self._change_at = (NEVER, False)        # when it was looked up, whether a changer does it
        self._said = ""
        self._n = 0
        self._io = threading.Lock()
        self._wrote = None
        self._writer: threading.Thread | None = None

    # ---- files
    def keep(self, settings: Path | None, memory: Path | None) -> None:
        """settings: the address and the minutes, by the tool table, the owner's alone to read. memory: what was called last, so that a console that is
        started again does not call it once more."""
        self._settings, self._memory, self._kept = settings, memory, {}
        got = self._read(settings).get(self._table())
        if isinstance(got, dict):
            url, wrong = read_address(got.get("url") or "")
            self._kept = {**({"url": url, "way": "json" if got.get("way") == "json" else "text"} if not wrong else {}), "soon": got["soon"] if got.get("soon") in SOON else 0}
        got = self._read(memory)
        call, now = got.get("call"), time.time()
        if isinstance(got.get("closed"), int) and isinstance(got.get("told"), str):
            fresh = isinstance(call, dict) and all(isinstance(call.get(k), v) for k, v in (("n", int), ("kind", str), ("text", str), ("at", int))) and 0 <= now - call["at"] < 12 * 3600
            self.call = {k: call[k] for k in ("n", "kind", "text", "at")} if fresh else None
            self.watch = Watch(closed=got["closed"], told=got["told"], stands=got["stands"] if fresh and got.get("stands") in ("wait", "soon", "end") else "")
        self._wrote = self._memo()

    def _table(self) -> str:
        return str(self.app.backend.tool_table_path.resolve())

    @staticmethod
    def _read(path: Path | None) -> dict:
        try:
            got = json.loads(path.read_text(encoding="utf-8")) if path else {}
        except (OSError, ValueError):
            got = {}
        return got if isinstance(got, dict) else {}

    @staticmethod
    def _write(path: Path, what: dict) -> None:
        """whole at every moment, and nobody else's to read at any"""
        path.parent.mkdir(parents=True, exist_ok=True)
        new = path.with_name(f".{path.name}.{secrets.token_hex(4)}")
        try:
            with os.fdopen(os.open(new, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8") as f:
                f.write(json.dumps(what) + "\n")
            os.replace(new, path)
        except BaseException:
            new.unlink(missing_ok=True)
            raise

    def _memo(self) -> tuple:
        w = self.watch
        return (w.closed, w.told, w.stands, self.call["n"] if self.call else 0)

    def _remember(self) -> None:
        memo = self._memo()
        if self._memory is None or memo == self._wrote:
            return
        self._wrote = memo
        what, path = {"closed": memo[0], "told": memo[1], "stands": memo[2], "call": self.call}, self._memory

        def write() -> None:
            with self._io:
                if memo != self._wrote:
                    return                      # something newer comes
                try:
                    self._write(path, what)
                except OSError as e:
                    self._trouble(f"what was called is not kept: {e.strerror}")
        self._writer = threading.Thread(target=write, name="alerts-memory", daemon=True)        # (a slow disk never holds up the console)
        self._writer.start()

    def close(self) -> None:
        """The console ends: what was called is written down"""
        if self._writer is not None:
            self._writer.join(2)

    def _trouble(self, what: str) -> None:
        if what != self._said:
            self._said = what
            print(f"[alerts] {what}", file=sys.stderr, flush=True)

    # ---- the machine
    def pressed(self, cmd: str) -> None:
        """Somebody pressed this on a page."""
        what = {"cycle_start": "start", "motion_stop": "stop"}.get(cmd, cmd)
        if what in ("start", "stop", "reset", "estop", "power"):
            self._pressed.append(what)

    def tick(self, st, now: float | None = None) -> None:
        """After the run log's look, with every state of the machine."""
        try:
            hands, w = tuple(self._pressed.popleft() for _ in range(len(self._pressed))), self.watch
            if w.first or w.run or w.lost is not None or hands or not st.connected or self.app.runs.now is not None or self.app.air.log.now is not None:         # (else nothing goes on)
                self._look(self._moment(st, time.monotonic() if now is None else now, hands))
        except Exception as exc:  # noqa: BLE001  the console goes on whatever happens here
            self._trouble(f"no calls: {type(exc).__name__}: {exc}")

    def _look(self, at: Moment) -> None:
        self.watch, calls = look(self.watch, at, self._kept.get("soon", 0), self._tool)
        for c in calls:
            self._raise(c)
        if self.call and not self.watch.stands:
            self.call = None
        self._remember()

    def _raise(self, c: Call) -> None:
        self._n = max(self._n + 1, self.call["n"] + 1 if self.call else 0, int(time.time()))        # (larger than those of an earlier console)
        self.call = {"n": self._n, "kind": c.kind, "text": clean(c.text), "at": int(time.time())}
        if self._kept.get("url") and not self.sender.send(self._kept, self.call["text"], c.kind):
            self._went("too many are waiting")

    def _went(self, why: str) -> None:
        self.last = {"ok": not why, "why": why, "at": int(time.time())}

    def _tool(self, n: int) -> str:
        """'T5, 3/8 end mill', as the page names it"""
        e = next((e for e in self.app.backend.read_tool_table() if int(e.tool) == n), None)
        words = re.split(r"[,(]", re.sub(r"\[[^\]]*\]", "", str(e.comment or "")))[0].strip() if e else ""
        if e and (not words or words.lower().startswith("sim tool")):
            words = f"{float(e.diameter):.4f}".rstrip("0").rstrip(".") + (" mm" if getattr(self.app.backend, "ini_is_metric", False) else " in") if e.diameter else ""
        return f"T{n}, {words}" if words else f"T{n}"

    def _log(self):
        """The log that has the run: one in the air has its own, also for the look that sees its end"""
        air = self.app.air.log
        return air if air.now is not None or (self.watch.run and any(r["id"] == self.watch.run for r in air.rows[-3:])) else self.app.runs

    def _moment(self, st, t: float, hands: tuple) -> Moment:
        app, log = self.app, self._log()
        run = log.now
        if not st.connected:
            return Moment(t, linked=False, pressed=hands)
        row = next((r for r in reversed(log.rows) if run is None or r["id"] != run["id"]), None)
        ended = {**row, "recent": row["ended"] == "lost" and time.time() - row["end"] < OLD} if row else None
        if run is None:
            return Moment(t, name=_stem(row["program"]) if row else "", faults=app._fault_total, pressed=hands, ended=ended)
        if run["asked"]:                            # it is ended by hand, or to measure a tool
            hands = (*hands, "reset")
        on = st.task_mode == "AUTO" and not app._machine_idle(st) and st.machine_on and not st.estop
        held, k = st.paused or st.interp_state == "PAUSED", 25.4 if getattr(app.backend, "ini_is_metric", False) else 1.0
        ahead = self._program()
        return Moment(t, run=run["id"], name=_stem(run["program"]), on=on, held=held, change=int(st.tool_change_number or 0) if st.tool_change else None,
                      stop=self._stop(st, ahead, log.taken_up) if on and held else "", line=int(st.raw_exec_line or 0), steps=bool(app.core.single_block), changer=st.tool_change and self._changer(t),
                      faults=app._fault_total, pressed=hands, ended=ended, place=tuple(float(v) / k for v in st.pos_mach[:3]), air=log is not app.runs,
                      left=self._left(st, ahead, run, log.taken_up) if self._kept.get("soon") and on and not held else None)

    def _changer(self, t: float) -> bool:
        """the machine changes tools itself: said on the Tools page"""
        if not 0 <= t - self._change_at[0] < 5:
            self._change_at = (t, self.app.change_minutes() < 0.5)
        return self._change_at[1]

    def _program(self) -> Ahead:
        """What lies ahead in the program that is loaded. Worked out in a thread: a long one takes seconds. Until then nothing is known of it"""
        app, version = self.app, self.app.backend.program_version()
        if self._ahead.version == version or self._making == version:
            return self._ahead if self._ahead.version == version else Ahead()
        self._making = version
        info = app.backend.program_info()

        def make() -> None:
            from sim_timing import max_linear_ips, segment_speeds
            from tool_lengths import stops
            try:
                segs, gcode = info.get("segments") or [], str(info.get("gcode") or "")
                made = ahead_of(version, segs, gcode, [(s["line"], s["tool"]) for s in stops(gcode)], segment_speeds(segs, gcode, max_linear_ips(getattr(app.backend, "ini_path", None))))
                if self._making == version:
                    self._ahead = made
            except Exception as exc:  # noqa: BLE001
                self._trouble(f"the stops of this program are not known: {type(exc).__name__}: {exc}")
        if sys.platform == "emscripten":            # (the online copy has no threads)
            make()
        else:
            threading.Thread(target=make, name="alerts-ahead", daemon=True).start()
        return self._ahead if self._ahead.version == version else Ahead()

    def _stop(self, st, ahead: Ahead, taken: bool) -> str:
        """The stop of the program that it stands at, "": it is held at another place, so somebody holds it. It stands there when LinuxCNC has come that
        far and the tool is where the last move before the stop ends"""
        live = self.app._live
        if taken and ahead.version >= 0 and not ahead.known:
            return "held"               # a console that ends takes the text of its program with it, and the one after it finds the machine in the middle of a run
        line = max(int(st.raw_exec_line or st.exec_line or 0), self.app.backend.run_from)
        line = live.line if live.line and not taken else line
        segs, k = self.app._run_of[1] if len(self.app._run_of) > 1 else [], 25.4 if getattr(self.app.backend, "ini_is_metric", False) else 1.0
        for ln, kind, optional in ahead.stops:
            if line > ln + 1 or (optional and not st.optional_stop):
                continue
            j = bisect_left(segs, ln, key=lambda q: int(q.line)) - 1
            s = segs[j] if j >= 0 else None
            there = s is None or (int(s.line) <= line and math.dist([v / k for v in st.pos_work], (s.x1, s.y1, s.z1)) < 0.02)
            # (where the place on the path is not known, with turned axes for one, LinuxCNC's line has to do)
            return kind if there or (live.lost > 2 and not taken and line >= ln) else ""
        return ""

    def _left(self, st, ahead: Ahead, run: dict, taken: bool) -> tuple | None:
        """(seconds until somebody is needed, what, which), by the moves that are left and by how long those before them really took"""
        live = self.app._live
        if len(ahead.at) < 2 or taken or live.last_pos is None or live.idx + 1 >= len(ahead.at):
            return None
        i, changer = live.idx, self._changer(time.monotonic())
        here = ahead.at[i] + (ahead.at[i + 1] - ahead.at[i]) * live.frac
        for k, what, which, optional in ahead.waits:
            if k <= i or (optional and not st.optional_stop) or (what == "tool" and changer):
                continue
            segs = self.app._run_of[1]
            began = ahead.at[bisect_left(segs, run["from"], key=lambda q: int(q.line))] if run["from"] else 0.0
            planned = run["plan"] * 60 / (ahead.at[-1] - began) if run["plan"] and ahead.at[-1] - began > 1 else 1.0
            pace = max(0.3, min(5.0, (run["cut"] + 120 * planned) / (max(0.0, here - began) + 120)))
            return (ahead.at[k] - here) * pace, what, which
        return None

    # ---- for the pages
    def said(self, may_run: bool) -> dict:
        """What the page shows of the settings. Of the address only its host, and that only to who may run the machine"""
        url = self._kept.get("url", "")
        out = {"soon": self._kept.get("soon", 0), "set": bool(url), "can": "" if sys.platform != "emscripten" else "This copy runs in your browser and has no machine. An address can be called by the console at a machine only"}
        return {**out, "host": urllib.parse.urlsplit(url).hostname, "way": self._kept["way"], "last": self.last} if url and may_run else out

    def _change(self, **what) -> tuple[bool, str]:
        new = {k: v for k, v in {**self._kept, **what}.items() if v is not None}
        if self._settings is not None:
            try:
                with self._io:
                    self._write(self._settings, {**self._read(self._settings), self._table(): new})
            except OSError as e:
                return False, f"Not kept: {e.strerror}"
        self._kept = new
        return True, ""

    def action(self, req: dict) -> dict:
        """Only who may run the machine gets here (login.py)"""
        act, ok, msg = req.get("action"), False, "That is not known here"
        if act == "seen":
            ok, msg = True, ""
            with self.app._lock:
                if self.call and self.call["n"] == req.get("n"):
                    self.call = None
                    self._remember()
        elif act == "soon":
            ok, msg = self._change(soon=req["minutes"]) if type(req.get("minutes")) is int and req["minutes"] in SOON else (False, "How many minutes before?")
        elif act == "address" and self.said(True)["can"]:
            msg = self.said(True)["can"]
        elif act == "address":
            if req.get("url") == "":
                ok, msg = self._change(url=None, way=None)
                msg = msg or "No address is called any more"
            else:
                url, msg = read_address(req.get("url"))
                if url:
                    ok, msg = self._change(url=url, way="json" if req.get("way") == "json" else "text")
                    self.last = None
        elif act == "try":
            ok, msg = self._try()
        return {"ok": ok, "message": msg, "alerts": self.said(True)}

    def _try(self) -> tuple[bool, str]:
        if not self._kept.get("url"):
            return False, "There is no address yet"
        got: queue.Queue = queue.Queue()
        if not self.sender.send(self._kept, "This is a try. Your mill can call you", "try", got.put):
            return False, "Too many are waiting"
        try:
            why = got.get(timeout=2 * MOST_ALL + AGAIN + 5)
        except queue.Empty:
            why = "no answer in time"
        return (False, f"It did not get there: {why}") if why else (True, "It got there. Look at your phone")


def _stem(name: str) -> str:
    return re.sub(r"\.[^.]*$", "", str(name))
