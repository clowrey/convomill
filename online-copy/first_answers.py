#!/usr/bin/env python3
"""The first picture of the public copy: what its page asks at its start is answered beforehand, so that a visitor sees the part while Python still loads.

    python3 online-copy/first_answers.py OUT_DIR          (build.py does it itself, as its last step)

OUT_DIR holds bundle.json, the service as the browser gets it. It is unpacked and started here, once for each program that comes with the page (somebody who
comes back sees the one that was open last), and asked what the page asks (QUESTIONS). first/PROGRAM.json then holds
  {"mark": of which bundle, "seed": the number its program versions begin with, "program", "state": the first one of the stream, "answers": {question: [status, type, body]}}
offline.js answers from it until the service in the browser is there, which boots with the same seed: the same versions and numbers, so nothing is loaded again.
A question that is not in it waits for the service. The pages name the mark, so answers of another build are never used.
"""
from __future__ import annotations

import base64
import calendar
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.parse
from pathlib import Path

SEED = 1000                 # (the service itself begins with the time: these are never the same)
CAME = calendar.timegm((2026, 1, 1, 0, 0, 0))              # as offline_host.js dates them
# what next.js asks before anybody has touched it (test_offline_first.mjs runs the page on these alone); {n}: the open program
QUESTIONS = ("/api/login", "/api/status", "/api/alerts", "/api/ai", "/api/tools", "/api/program?short=1", "/api/part", "/api/part/sides",
             "/api/photos?program={n}", "/api/runs", "/api/shop", "/api/history?name={n}&waits=1", "/api/history?name={n}", "/api/catalog/small?name={n}", "/api/catalog")


def files_of(out: Path) -> dict[str, str]:
    """all that the service gets: what is in bundle.json, and the programs that come after it"""
    bundle = json.loads((out / "bundle.json").read_text(encoding="utf-8"))
    return {**bundle["files"], **{rel: (out / bundle["at"] / f"{Path(rel).name}.txt").read_text(encoding="utf-8") for rel in bundle.get("later", ())}}


def mark_of(files: dict[str, str]) -> str:
    return hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()[:16]


def _child(root: Path, programs: str, host_at: str, into: Path, mark: str, only: list[str]) -> None:
    """In a Python of its own, with an empty home: as in a browser that comes here for the first time"""
    sys.modules["pwd"] = None               # type: ignore[assignment]      (it would tell whose computer this is, and find their programs)
    sys.path.insert(0, str(root / host_at))
    import host
    import switches                         # (the unpacked one, as all of the service here: what is not shown is not asked for)
    asked = [*QUESTIONS, *(["/api/jobs"] if switches.DAY_LIST else [])]
    sys.platform = "emscripten"             # (what depends on it is asked for only now)
    folder = root / programs
    came = {p.name for p in folder.iterdir()}

    def clean(text: str) -> str:
        text = text.replace(str(root), "/repo").replace(os.environ["HOME"], "/home/pyodide").replace(os.environ["TMPDIR"], "/tmp")
        return re.sub(r"/tmp/dpweb-tools-\w+", "/tmp/dpweb-tools", text)

    def answer(url: str) -> list:
        status, kind, body = host.answer("GET", url)
        return [status, kind, {"b64": base64.b64encode(body).decode()} if kind.startswith("image/") else clean(body.decode("utf-8"))]
    for name in sorted(n for n in came if n.lower().endswith((".dp", ".ngc")) and (not only or n in only)):
        host.boot(name, SEED)
        host.tick()
        if host.opened() != name:
            raise SystemExit(f"{name} does not open")
        n = urllib.parse.quote(name, safe="")
        answers = {url: answer(url) for url in (q.format(n=n) for q in asked)}
        small = json.loads(answers[f"/api/catalog/small?name={n}"][2])
        if small.get("there"):
            url = f"/api/catalog/small?name={n}&v={small['v']}"
            answers[url] = answer(url)
        host.tick()
        state = {**json.loads(host._app._state_json), "t": 0}
        more = {p.name for p in folder.iterdir()} - came
        if more:
            raise SystemExit(f"asking left something behind: {sorted(more)}")
        (into / f"{name}.json").write_text(json.dumps({"mark": mark, "seed": SEED, "program": name, "state": state, "answers": answers}, separators=(",", ":")), encoding="utf-8")


def make(out: Path, only: set[str] = frozenset()) -> dict:
    """only: for these programs, else for all of them"""
    # (only here: the child has the unpacked service on its path, and nothing of this folder)
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
    import folders
    programs, host_at = (p.relative_to(folders.REPO).as_posix() for p in (folders.PROGRAMS, Path(__file__).resolve().parent))
    files = files_of(out)
    mark, into = mark_of(files), out / "first"
    into.mkdir(exist_ok=True)
    for p in into.iterdir():
        p.unlink()
    with tempfile.TemporaryDirectory() as tmp:
        root, home, temp = (Path(tmp) / n for n in ("repo", "home", "tmp"))
        for p in (home, temp):
            p.mkdir()
        for rel, text in files.items():
            p = root / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(text, encoding="utf-8")
        for p in (root / programs).iterdir():
            os.utime(p, (CAME, CAME))
        env = {"PATH": os.environ.get("PATH", ""), "HOME": str(home), "TMPDIR": str(temp), "LANG": "C.UTF-8", "TZ": "UTC"}
        done = subprocess.run([sys.executable, "-I", "-B", str(Path(__file__).resolve()), "--child", str(root), programs, host_at, str(into.resolve()), mark, *only], env=env, cwd=tmp, capture_output=True, text=True)
        if done.returncode:
            raise SystemExit(f"the first answers could not be made: {done.stderr[-2000:]}")
    return {"mark": mark, "programs": sorted(p.name[:-5] for p in into.iterdir()), "bytes": sum(p.stat().st_size for p in into.iterdir())}


if __name__ == "__main__":
    if len(sys.argv) > 6 and sys.argv[1] == "--child":
        _child(Path(sys.argv[2]), sys.argv[3], sys.argv[4], Path(sys.argv[5]), sys.argv[6], sys.argv[7:])
    elif len(sys.argv) == 2:
        print(json.dumps(make(Path(sys.argv[1]))))
    else:
        raise SystemExit(__doc__)
