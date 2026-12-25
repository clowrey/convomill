"""gcode_text.py - a plain G-code program as text somebody has changed: can it be read, and what does LinuxCNC say of it?

faults() looks at each line by itself: quick, asked for while it is typed, and all there is without a LinuxCNC (the
online copy). machine_check() runs the whole program through LinuxCNC's own interpreter (linuxcnc/get-linuxcnc/rs274.sh), which moves
nothing: arcs that don't close, a feed that is missing, a tool that is not in the table."""
from __future__ import annotations

import os
import re
import subprocess
import tempfile
from pathlib import Path

import folders

MAX_FAULTS = 50
_NUMBER = r"[+-]?(?:\d+\.?\d*|\.\d+)"
_LINE = re.compile(rf"(?:[A-Z$]{_NUMBER})*", re.I)          # ($: which spindle)
_OWORD = re.compile(r"^(?:N\d+(?:\.\d+)?)?O(?:<[^>]*>|\d+|\[)", re.I)


def faults(text: str, tools: set[int] | None = None) -> list[dict]:
    """[{line, level: error|warning, text}]: what can't be read, and tools that are not in the table."""
    out: list[dict] = []
    ends = False
    for n, raw in enumerate(text.split("\n"), 1):
        if len(out) >= MAX_FAULTS:
            break
        code = re.sub(r"\([^()]*\)", "", raw)
        if ";" in code:
            code = code[:code.index(";")]
        code = re.sub(r"\s+", "", code)
        if not code or code.startswith("%"):
            ends = ends or code == "%" and n > 1
            continue
        if "(" in code or ")" in code:
            out.append({"line": n, "level": "error", "text": "A comment here is not closed: it goes in ( and )"})
            continue
        ends = ends or bool(re.search(r"M0*(?:2|30)(?!\d)", code, re.I))
        code = code.lstrip("/")
        if "@" in code or "^" in code:       # right for LinuxCNC, but the page's picture and its check would leave the move out
            out.append({"line": n, "level": "error", "always": True, "text": "@ and ^ (a distance and an angle) can't be shown here: write X and Y"})
            continue
        if "#" in code or "[" in code or _OWORD.match(code):           # parameters, sums, subroutines: LinuxCNC reads those
            if code.count("[") != code.count("]"):
                out.append({"line": n, "level": "error", "text": "A [ here has no ], or the other way round"})
            continue
        m = _LINE.match(code)
        if m.end() < len(code):
            out.append({"line": n, "level": "error", "text": f"Can't read \"{code[m.end():m.end() + 12]}\": a letter and then its number, such as X1.5"})
            continue
        if tools is not None:
            for t in re.findall(r"T0*(\d+)(?![\d.])", code, re.I):
                if int(t) and int(t) not in tools:
                    out.append({"line": n, "level": "warning", "text": f"T{t} is not in the tool table"})
    if not ends and not out and text.strip():
        out.append({"line": None, "level": "warning", "text": "The program has no end: M30"})
    return out


def as_bytes(text: str, old: bytes) -> tuple[bytes, int]:
    """The text as its file is to hold it, and the first line that can't be kept (0: none). A file that is not UTF-8
    (an umlaut from an older program) came to the page with a mark for each such letter: lines nobody touched keep
    their own bytes."""
    text = text if text.endswith("\n") else text + "\n"
    try:
        old.decode("utf-8")
        return text.encode("utf-8"), 0
    except UnicodeDecodeError:
        was = {ln.rstrip(b"\r").decode("utf-8", errors="replace").rstrip(): ln.rstrip(b"\r") for ln in old.split(b"\n")}
    out = []
    for n, ln in enumerate(text[:-1].split("\n"), 1):
        kept = was.get(ln.rstrip())
        if kept is None and "\ufffd" in ln:
            return b"", n
        out.append(ln.encode("utf-8") if kept is None else kept)
    return b"\n".join(out) + b"\n", 0


def _prefix() -> str | None:
    """Where LinuxCNC's interpreter is: the one linuxcnc/get-linuxcnc/setup-rs274.sh put there, or the machine's own."""
    for p in (os.environ.get("RS274_PREFIX"), str(Path.home() / "opt/linuxcnc-2.9.4"), "/"):
        if p and (Path(p) / "usr/bin/rs274").exists():
            return p
    return None


def machine_check(text: str, tool_table: Path | None, *, changed_from: str = "", timeout: int = 20) -> dict | None:
    """What LinuxCNC's interpreter says of the whole program: {"ok", "line", "source", "text"}; None: it is not here, or
    gave no answer. line: 1-based, None when it can't be told. changed_from: the program before the change; of two
    lines that read the same the one that is new is meant."""
    prefix = _prefix()
    if prefix is None or os.name == "nt":
        return None
    with tempfile.TemporaryDirectory(prefix="gcode-check.") as d:
        f = Path(d) / "program.ngc"
        f.write_text(text if text.endswith("\n") else text + "\n", encoding="utf-8")
        cmd = ["bash", str(folders.REPO / "linuxcnc/get-linuxcnc/rs274.sh"), str(f), "--subpath", str(folders.REPO / "linuxcnc/subroutines"), "--timeout", str(timeout)]
        if tool_table is not None and Path(tool_table).is_file():
            cmd += ["--tools", str(tool_table)]
        try:
            r = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, errors="replace", check=False,
                               timeout=timeout + 10, env={**os.environ, "RS274_PREFIX": prefix})
        except (OSError, subprocess.TimeoutExpired):
            return None
    if r.returncode == 0:
        return {"ok": True, "line": None, "source": "", "text": ""}
    if r.returncode != 1:
        return None
    said = [ln for ln in r.stderr.split("\n") if ln.strip() and not ln.startswith("rs274.sh:")]
    source = said[-1].strip() if len(said) > 1 else ""
    words = " ".join(ln.strip() for ln in (said[:-1] if source else said))[:200] or "It stops there"
    lines = [ln.strip() for ln in text.split("\n")]
    same = [i for i, ln in enumerate(lines, 1) if source and ln == source]
    if len(same) > 1 and changed_from:
        had = [ln.strip() for ln in changed_from.split("\n")]
        # what is the same at the front and at the back was there before
        front = next((i for i, (a, b) in enumerate(zip(lines, had)) if a != b), min(len(lines), len(had)))
        back = next((i for i, (a, b) in enumerate(zip(reversed(lines), reversed(had))) if a != b), 0)
        same = [i for i in same if front < i <= len(lines) - back] or same
    return {"ok": False, "line": same[0] if same else None, "source": source, "text": words}
