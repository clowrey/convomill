"""Where everything lies: the one list of folders for the service, the online copy and the tests. Whoever moves a folder changes it here.

What the browser loads has the address of its place: PAGE says which folder stands behind the first part of an address, and the modules name each other by where
they lie (./x.js), so no address is put together anywhere else. The pages themselves keep the short addresses they always had (PAGES).
"""
from __future__ import annotations

import atexit
import shutil
import sys
import tempfile
from functools import lru_cache
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]

# ---- for the browser: how an address begins -> the folder. The address of a file is its place in the repository
PAGE = {first: REPO / first for first in ("page", "planner", "simulator", "classic/older-page", "classic/old-control-look", "add-ons", "examples/ask-the-assistant", "linuxcnc/subroutines")}
TOP = REPO                      # the addresses are the ways from here
# short address -> where that page lies, as an address
PAGES = {"/": "page/page.html", "/run": "page/page.html", "/next.html": "page/page.html", "/current.html": "classic/older-page/index.html", "/index.html": "classic/older-page/index.html",
         "/classic.html": "classic/old-control-look/classic.html", "/handbook.html": "page/help/handbook.html", "/login.html": "page/login.html"}
ASKED = "examples/ask-the-assistant/"        # what the assistant is tried with: not in the online copy, which has none
ADD_ONS = "add-ons/"            # what a shop can have beside the page: loaded where the folder is there (page/add_ons.js), never in the online copy
KINDS = frozenset({".ngc", ".html", ".js", ".mjs", ".css", ".py", ".json", ".svg", ".txt", ".jpg", ".png", ".webp"})
NOT_SENT = frozenset({"tests"})

# ---- for Python: where the modules are. All their names are different, so it doesn't matter which folder comes first
SERVICE = ("server", "server/machine", "server/measuring", "server/tools", "server/programs", "server/shop", "server/assistant", "classic/old-control-look", "translator", "linuxcnc")
BESIDE = ("planner/python", "online-copy", "examples", "for-developers", "tests/helpers", "linuxcnc/practice-machine")          # for tests and for whoever changes the code

# ---- the rest
PROGRAMS = REPO / "examples" / "programs"               # the programs that come with the page
DEFAULT_PROGRAMS = PROGRAMS                             # what is listed where nobody says another folder. Tests have those to test with in it, too
SUBROUTINES = REPO / "linuxcnc" / "subroutines"         # what LinuxCNC calls
PRACTICE = REPO / "linuxcnc" / "practice-machine"       # LinuxCNC's pretend mill: its INI, its tools
PRACTICE_INI = PRACTICE / "practice-machine.ini"
READ_GCODE = REPO / "linuxcnc" / "get-linuxcnc" / "rs274.sh"       # LinuxCNC's own reader, on its own


def import_all(tests: bool = False) -> None:
    """the service's modules can be imported by name from here on; tests: and the tests', which use each other"""
    more = [*BESIDE, *sorted({p.parent.relative_to(REPO).as_posix() for top in ("tests", "add-ons") for p in (REPO / top).rglob("test_*.py")})] if tests else []
    if tests and DEFAULT_PROGRAMS == PROGRAMS:
        globals()["DEFAULT_PROGRAMS"] = _all_in_one()
    for p in (str(REPO / n) for n in (*SERVICE, *more)):
        if p not in sys.path and Path(p).is_dir():
            sys.path.append(p) if p.endswith(tuple(more)) and more else sys.path.insert(0, p)


def served(address: str) -> Path | None:
    """The file behind an address (without its "/" in front), None where no browser gets one."""
    parts = address.split("/")
    if "\\" in address or "\0" in address or any(q in ("", ".", "..") or q in NOT_SENT for q in parts):
        return None
    first = next((q for q in PAGE if address.startswith(q + "/")), None)
    if first is None:
        return None
    try:
        p, folder = PAGE[first].joinpath(address[len(first) + 1:]).resolve(), PAGE[first].resolve()
        return p if folder in p.parents and p.suffix in KINDS and p.is_file() else None
    except (OSError, ValueError):
        return None


def page_files() -> dict[str, Path]:
    """All that a browser can get: address -> file"""
    return files_in(PAGE)


def files_in(page: dict[str, Path]) -> dict[str, Path]:
    out = {}
    for first, folder in page.items():
        for p in folder.rglob("*"):
            rel = p.relative_to(folder)
            if p.suffix in KINDS and not NOT_SENT.intersection(rel.parts) and p.is_file():
                out[f"{first}/{rel.as_posix()}" if first else rel.as_posix()] = p
    return out


@lru_cache(maxsize=1)
def _by_name() -> dict[str, str]:
    return {a.rsplit("/", 1)[-1]: a for a in sorted(page_files(), reverse=True)}


def address_of(name: str) -> str:
    """The address of the page's file with this name: no two have the same one. (The online copy's service has no such files: there it is the name)"""
    return _by_name().get(name, name)


def page_file(name: str) -> Path:
    """The page's file with this name, wherever it lies."""
    p = served(_by_name().get(name, name))
    if p is None:
        raise FileNotFoundError(name)
    return p


class _Anywhere:
    """Files in several folders as if they lay in one, for the tests: THESE / "name", THESE.glob("*.dp")"""

    def __init__(self, *tops: str):
        self._tops = tops

    def _all(self):
        for top in self._tops:
            for p in sorted((REPO / top).rglob("*")):
                if p.is_file() and "prebuilt" not in p.parts and "__pycache__" not in p.parts:
                    yield p

    def glob(self, pattern: str) -> list[Path]:
        return sorted((p for p in self._all() if p.match(pattern)), key=lambda p: p.name)

    def __truediv__(self, name) -> Path:
        name = str(name)
        return next((p for p in self._all() if p.as_posix().endswith("/" + name)), REPO / self._tops[0] / name)

    def is_dir(self) -> bool:
        return True


def _all_in_one() -> Path:
    """a copy of the examples and of the programs to test with in one folder, thrown away at the end"""
    to = Path(tempfile.mkdtemp(prefix="cm-programs-"))
    atexit.register(shutil.rmtree, to, True)
    for p in ALL_PROGRAMS._all():
        if p.name != "README.md":
            shutil.copyfile(p, to / p.name)
    return to


ALL_PROGRAMS = _Anywhere("examples/programs", "tests/programs")
PAGE_FILES = _Anywhere("page", "planner", "simulator", "classic/older-page", "classic/old-control-look", "examples/ask-the-assistant")
FIXTURES = _Anywhere("tests/test-data", "tests/helpers")
