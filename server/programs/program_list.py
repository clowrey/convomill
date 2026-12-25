"""Which programs came with the page: so that the list can put somebody's own ones first (page/library/program_list.js). Dates don't say it: an update writes files anew.

came_programs.json holds a mark of each name, not the names. Written anew with:  python3 program_list.py
"""
from __future__ import annotations

import hashlib
import json
import subprocess
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import folders  # noqa: E402

folders.import_all()

FILE = folders.REPO / "server/programs/came_programs.json"
FOLDER = folders.PROGRAMS


def mark(name: str) -> str:
    return hashlib.sha1(name.strip().lower().encode("utf-8")).hexdigest()[:10]


def read() -> frozenset:
    try:
        return frozenset(json.loads(FILE.read_text(encoding="utf-8")))
    except (OSError, ValueError):
        return frozenset()


def shipped() -> list[str]:
    """the names that git knows; [] where there is no git"""
    try:
        r = subprocess.run(["git", "ls-files", "."], cwd=FOLDER, capture_output=True, text=True, timeout=20)
    except (OSError, subprocess.SubprocessError):
        return []
    return [n for n in r.stdout.splitlines() if "/" not in n and n.lower().endswith((".dp", ".ngc"))] if r.returncode == 0 else []


if __name__ == "__main__":
    names = shipped()
    assert names, "no git here"
    FILE.write_text(json.dumps(sorted({mark(n) for n in names} | read()), indent=0) + "\n", encoding="utf-8")
    print(len(names), "programs")
