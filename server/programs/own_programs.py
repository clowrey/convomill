#!/usr/bin/env python3
"""Somebody's own programs, outside of ConvoMill's folder: so an update never touches them, and they stay when ConvoMill's folder goes.

    python3 own_programs.py [FOLDER] [--from OLD_FOLDER] ... [--again]

The start scripts call it before LinuxCNC starts, and give LinuxCNC that folder for its programs (PROGRAM_PREFIX). It prints the folder. Without one it is
~/.local/share/convomill/programs. What it does there:

  the examples     are copied in. One that nobody has changed there is made new with an update; one that was changed or deleted is left alone
  what is one's own  in the folder of before (the one with the examples, and each OLD_FOLDER), with the log of the runs, the earlier states and the deleted ones, is copied over, once
  --again          for the hour in which somebody goes on working in the OLD_FOLDER after that: what has come or changed there since is copied, too, and takes the place of
                   its older copy, as long as nobody has changed or deleted that copy

Nothing else is ever deleted or written over, neither there nor here. .came.json in the folder says what was copied.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import folders  # noqa: E402

folders.import_all()
import program_list  # noqa: E402

NOTE = ".came.json"
KINDS = (".dp", ".ngc", ".nc", ".tap")
SHOWN = frozenset({"bracket", "drill_row", "ellipse_and_hex_pocket", "helical_bore_and_thread"})        # examples without a part of their own (the same as online)
LEFT = (".lock", ".tmp")


def default() -> Path:
    data = os.environ.get("CONVOMILL_DATA") or Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share") / "convomill"
    return Path(data) / "programs"


def _mark(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def _stem(name: str) -> str:
    return name.split(".", 1)[0] if not name.startswith(".") else name


def _changed(folder: Path) -> set[str]:
    """names of files that git knows there and that somebody has changed; without git: none"""
    try:
        r = subprocess.run(["git", "ls-files", "-m", "."], cwd=folder, capture_output=True, text=True, timeout=20)
    except (OSError, subprocess.SubprocessError):
        return set()
    return set(r.stdout.splitlines()) if r.returncode == 0 else set()


def sorted_out(folder: Path) -> tuple[list[Path], list[Path]]:
    """the files of a folder: the examples, and what somebody has made. What came to test with is neither"""
    files = [p for p in sorted(folder.iterdir()) if p.is_file() and not p.is_symlink() and not p.name.endswith(LEFT) and p.name != NOTE]
    known, changed = program_list.read(), _changed(folder)
    came = {_stem(p.name) for p in files if p.suffix.lower() in KINDS and program_list.mark(p.name) in known}
    examples, own = [], []
    for p in files:
        if _stem(p.name) not in came or p.name in changed:
            if p.name not in ("README.md", ".gitkeep"):
                own.append(p)
            continue
        side = folder / f"{_stem(p.name)}.cad.json"
        try:
            example = _stem(p.name) in SHOWN or json.loads(side.read_text(encoding="utf-8")).get("example") is True
        except (OSError, ValueError, AttributeError):
            example = False
        if example:
            examples.append(p)
    return examples, own


def _copy(p: Path, to: Path) -> None:
    half = to.with_name(f".{to.name}.{os.getpid()}.tmp")
    shutil.copy2(p, half)
    os.replace(half, to)


def bring(to: Path, came: Path = folders.PROGRAMS, before: tuple[Path, ...] = (), again: bool = False) -> dict:
    """Fills the folder as said above. {examples, new, own: how many files were copied}"""
    to.mkdir(parents=True, exist_ok=True)
    note = to / NOTE
    try:
        said = json.loads(note.read_text(encoding="utf-8"))
        marks, done, taken = dict(said["came"]), list(said["from"]), dict(said.get("own") or {})
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        marks, done, taken = {}, [], {}
    count = {"examples": 0, "new": 0, "own": 0}
    examples, _ = sorted_out(came)
    def take(p: Path, name: str, more: bool) -> None:
        """a file of one's own; more: its folder was copied before, and this may be newer than the copy"""
        there, mark, had = to / name, _mark(p), taken.get(name)
        if there.exists():
            if not more or had is None or had == mark or _mark(there) != had:
                return                      # (as it was, or changed by somebody: theirs)
        elif more and had is not None:
            return                          # deleted here
        there.parent.mkdir(parents=True, exist_ok=True)
        _copy(p, there)
        taken[name] = mark
        count["own"] += 1

    # first what is one's own, so that no example takes its place
    for folder in (came, *before):
        folder = folder.resolve()
        more = str(folder) in done
        if more and not (again and folder != came.resolve()) or not folder.is_dir() or folder == to.resolve():
            continue
        for p in sorted_out(folder)[1]:
            take(p, p.name, more)
        for part in (".history", ".deleted"):
            for p in sorted((folder / part).rglob("*")) if (folder / part).is_dir() else ():
                if p.is_file():
                    take(p, p.relative_to(folder).as_posix(), more)
        if not more:
            done.append(str(folder))
    for p in examples:
        there, mark = to / p.name, _mark(p)
        if marks.get(p.name) == mark:
            continue
        if p.name in marks:
            if not there.is_file() or _mark(there) != marks[p.name]:
                continue                    # deleted, or changed by somebody: theirs
            _copy(p, there)
            count["new"] += 1
        elif there.exists():
            if _mark(there) != mark:
                continue
        else:
            _copy(p, there)
            count["examples"] += 1
        marks[p.name] = mark
    half = note.with_name(f"{NOTE}.{os.getpid()}.tmp")
    half.write_text(json.dumps({"came": marks, "from": done, "own": taken}, indent=0) + "\n", encoding="utf-8")
    os.replace(half, note)
    return count


def outside(folder: Path, demo: bool = False) -> Path:
    """Where the service keeps programs whose INI says folder. The examples' own folder in ConvoMill is only read: with CONVOMILL_DATA set they are copied into that one, and
    everything that is saved goes there. So does the demo where it is not set, into a folder beside the shop's own programs: what is tried there is never among them"""
    if folder.resolve() != folders.PROGRAMS or not (demo or os.environ.get("CONVOMILL_DATA")):
        return folder
    to = default() if os.environ.get("CONVOMILL_DATA") else default().parent / "demo" / "programs"
    bring(to)
    return to


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("folder", nargs="?", type=Path)
    ap.add_argument("--from", dest="before", action="append", type=Path, default=[])
    ap.add_argument("--again", action="store_true")
    args = ap.parse_args(argv)
    to = args.folder or default()
    count = bring(to, before=tuple(args.before), again=args.again)
    if any(count.values()):
        print(f"{to}: {count['examples']} files of the examples copied, {count['new']} of them made new, {count['own']} of your own taken over (the old ones are still there)", file=sys.stderr)
    print(to)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
