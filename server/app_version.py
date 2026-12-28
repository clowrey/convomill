"""Which version this is, as the file VERSION at the top says it: the one place for that number. The page has it out of its own head (page_files.py and online-copy/build.py
write it there), and a G-code file that is saved says it in a comment, so that it can be told later what a program was made with."""
from __future__ import annotations

import re

import folders

FILE = folders.REPO / "VERSION"
STAMP = re.compile(r"^[ \t]*\(CONVOMILL \d[\w.+-]*\)[ \t]*\r?$")          # (as in page/help/version.js)
_META = '<meta name="convomill-version" content="">'


def _read() -> str:
    try:
        said = FILE.read_text(encoding="utf-8").strip()
    except OSError:
        said = ""
    return said if re.fullmatch(r"\d[\w.+-]*", said) else "0-unknown"


VERSION = _read()


def stamped(text: str) -> str:
    """G-code with the version in a comment of its own, under the program's name. One that says it already keeps what it says: its cuts are from then.
    A "%" at the very top stays there, as LinuxCNC wants it."""
    lines = text.split("\n")
    if any(STAMP.match(q) for q in lines[:60]):
        return text
    at = next((i for i, q in enumerate(lines) if q.strip()), None)
    if at is None:
        return text
    end = "\r" if lines[at].endswith("\r") else ""
    if lines[at].strip() == "%":
        at += 1
    if at < len(lines) and re.fullmatch(r"\s*\([^()]*\)\s*", lines[at]):
        at += 1
    return "\n".join([*lines[:at], f"(CONVOMILL {VERSION}){end}", *lines[at:]])


def in_page(html: str) -> str:
    """a page that asks for it gets the number in its head"""
    return html.replace(_META, _META.replace('""', f'"{VERSION}"'))
