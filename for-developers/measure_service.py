#!/usr/bin/env python3
"""How long the service keeps the machine's state waiting: the usual work of a page, done over HTTP on a demo machine, and for each piece of it how long the
console's lock was held at the most, by whom, and the longest time between two looks at the machine.

    python3 measure_service.py [--letters 2000000]
    python3 measure_service.py --serve [--letters N]        only serves such a demo, until its input ends: for measure_states.mjs and test_page_start.mjs

LinuxCNC's own motion never waits for any of this (it is another process, in real time); what waits is what the page shows, and a command from it (the stops
go past the lock). Nothing of the shop's is touched: programs, tools and settings are in a folder of its own that is thrown away."""
from __future__ import annotations

import argparse
import json
import shutil
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import connections  # noqa: E402
import login  # noqa: E402
import server  # noqa: E402


class WatchedLock:
    """An RLock that knows who held it the longest."""

    def __init__(self):
        self._lock, self._depth, self._since, self._who = threading.RLock(), 0, 0.0, ""
        self.worst: dict[str, float] = {}

    def acquire(self, *a, **k):
        got = self._lock.acquire(*a, **k)
        if got:
            self._depth += 1
            if self._depth == 1:
                f = sys._getframe(1)
                while f and f.f_code.co_name in ("__enter__", "acquire"):
                    f = f.f_back
                own = f"{f.f_code.co_name}:{f.f_lineno}" if f else "?"
                self._who, self._since = own, time.perf_counter()
        return got

    def release(self):
        if self._depth == 1:
            held = time.perf_counter() - self._since
            if held > self.worst.get(self._who, 0):
                self.worst[self._who] = held
        self._depth -= 1
        self._lock.release()

    __enter__ = acquire

    def __exit__(self, *_a):
        self.release()

    def new(self) -> dict[str, float]:
        got, self.worst = self.worst, {}
        return got


def long_program(letters: int) -> str:
    """like a turbine wheel: tools with many short moves over a curved face"""
    out, size, t, k = ["(made)\nG17 G40 G49 G80 G90 G91.1 G94\nG20\nG54\n"], 60, 0, 0
    while size < letters:
        if k % 40_000 == 0:
            t += 1
            q = f"{'G0 Z1' if t > 1 else ''}\nT{t} M6 G43 H{t}\nS{1000 + t} M3\nG0 X0 Y0\nG0 Z0.1\n(CUT {t}: 1)\nG1 Z-0.1 F{10 + t}\n"
        else:
            q = f"X{(k % 400) * 0.01:.3f}Y{(k // 400 % 300) * 0.01:.3f}Z-{0.1 + 0.001 * (k * 7 % 83):.4f}\n"
        k += 1
        out.append(q)
        size += len(q)
    return "".join(out) + "G0 Z1\nM30\n"


class Watched:
    """A demo console with its lock watched, and a page's questions to it."""

    def __init__(self, folder: Path, port: int = 0):
        server.TOOLS_OUT_FILE = folder / "tools_out.json"
        (folder / "programs").mkdir(exist_ok=True)
        self.app = app = server.WebConsole(server.make_backend(demo=True, program_dir=folder / "programs"))
        self.lock = app._lock = WatchedLock()
        self.looks: list[float] = []
        tick = app.tick_once

        def timed():
            tick()
            self.looks.append(time.perf_counter())
        app.tick_once = timed
        self.web = connections.Server(("127.0.0.1", port), server.make_handler(app, login.Login(app.backend, folder / "login.json")))
        threading.Thread(target=self.web.serve_forever, daemon=True).start()
        app.start()

    def close(self):
        self.web.shutdown()
        self.web.server_close()
        self.app.stop()

    def ask(self, path: str, body=None):
        req = urllib.request.Request(f"http://127.0.0.1:{self.web.server_address[1]}{path}", None if body is None else json.dumps(body).encode(), {"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=300) as r:
            return r.read()

    def during(self, act) -> dict:
        """what a piece of work costs: {took, held, by, wait: the longest without a look at the machine, bytes}"""
        time.sleep(0.05)
        self.lock.new()
        self.looks[:-1] = []
        began = time.perf_counter()
        got = act()
        took = time.perf_counter() - began
        time.sleep(0.06)
        looks = [*self.looks, time.perf_counter()]
        by, held = max(self.lock.new().items(), key=lambda q: q[1], default=("", 0.0))
        return {"took": took, "held": held, "by": by, "wait": max((b - a for a, b in zip(looks, looks[1:])), default=0.0), "bytes": len(got or b"")}


def usual(w: Watched, letters: int):
    """the usual work, piece by piece: (name, what it does)"""
    long = long_program(letters)
    small = (server.folders.PROGRAMS / server.DEFAULT_PROGRAM).read_text(encoding="utf-8")
    yield "nothing: the machine is only looked at", lambda: time.sleep(1.0)
    yield "a small program is put in the list", lambda: w.ask("/api/catalog", {"action": "add", "name": "SMALL.dp", "text": small})
    yield "it is opened", lambda: w.ask("/api/catalog", {"action": "load", "name": "SMALL.dp"})
    yield "the page fetches it", lambda: w.ask("/api/program")
    yield "the editor's lines", lambda: w.ask("/api/editor")
    yield "the tools", lambda: w.ask("/api/tools")
    yield "the list of programs", lambda: w.ask("/api/catalog")
    yield "the part behind it", lambda: w.ask("/api/part")
    yield "its other sides", lambda: w.ask("/api/part/sides")
    yield "today's jobs", lambda: w.ask("/api/jobs")
    yield f"a long program is put in ({letters / 1e6:g} million letters)", lambda: w.ask("/api/catalog", {"action": "add", "name": "LONG.ngc", "text": long})
    yield "the list of programs, with it", lambda: w.ask("/api/catalog")
    yield "it is opened", lambda: w.ask("/api/catalog", {"action": "load", "name": "LONG.ngc"})
    yield "nothing, with the long one open", lambda: time.sleep(1.0)
    yield "the page fetches it", lambda: w.ask("/api/program")
    yield "a second page fetches it", lambda: w.ask("/api/program")
    yield "the editor's lines", lambda: w.ask("/api/editor")
    yield "the part behind it", lambda: w.ask("/api/part")
    yield "today's jobs, with it", lambda: w.ask("/api/jobs")
    yield "the tools", lambda: w.ask("/api/tools")
    yield "the page is shown its steps in the setup", lambda: w.ask("/api/setup")
    yield "SIMULATE is switched on", lambda: w.ask("/api/cmd", {"cmd": "simulate", "value": True})
    yield "and started", lambda: w.ask("/api/cmd", {"cmd": "cycle_start"})
    yield "a second of the simulation", lambda: time.sleep(1.0)


def states(w: Watched) -> None:
    """what one state costs while something moves"""
    s = json.loads(w.app._state_json)
    sizes = sorted(((len(json.dumps(v, separators=(",", ":"))), k) for k, v in s.items()), reverse=True)
    print(f"a state: {len(w.app._state_json)} bytes; the longest parts: " + ", ".join(f"{k} {n}" for n, k in sizes[:6]))


def serve(letters: int) -> int:
    with tempfile.TemporaryDirectory(prefix="dp-measure-") as tmp:
        w = Watched(Path(tmp))
        try:
            here = Path(tmp) / "programs"
            for f in (server.folders.PROGRAMS).glob(f"{Path(server.DEFAULT_PROGRAM).stem}.*"):
                shutil.copyfile(f, here / f.name)
            name = server.DEFAULT_PROGRAM
            if letters:
                name = "LONG.ngc"
                (here / name).write_text(long_program(letters), encoding="utf-8")
            w.app.catalog_action({"action": "load", "name": name})
            print(f"http://127.0.0.1:{w.web.server_address[1]}", flush=True)
            sys.stdin.read()
        finally:
            w.close()
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--letters", type=int, default=2_000_000)
    ap.add_argument("--serve", action="store_true")
    args = ap.parse_args()
    if args.serve:
        return serve(args.letters if "--letters" in sys.argv else 0)
    with tempfile.TemporaryDirectory(prefix="dp-measure-") as tmp:
        w = Watched(Path(tmp))
        try:
            print(f"{'':56}{'took':>8}{'lock held':>11}{'state waits':>13}{'MB':>7}  held by   (s)")
            for name, act in usual(w, args.letters):
                r = w.during(act)
                print(f"{name:56}{r['took']:8.2f}{r['held']:11.3f}{r['wait']:13.3f}{r['bytes'] / 1e6:7.1f}  {r['by']}", flush=True)
            states(w)
        finally:
            w.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
