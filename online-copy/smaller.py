#!/usr/bin/env python3
"""Scripts and style sheets without their comments and indents, for the public copy: a third less to fetch and to read before the first picture. The code itself stays letter by
letter as it is in the repository, line by line, so that a message with a line in it can still be found.

    smaller(text) -> text      (by_version.py does it with all that it moves)

A script is taken apart only as far as it takes to know what is a comment: texts, `templates ${with code}` and /patterns/ stay as they are. tests/online-copy/test_smaller.mjs
compares all of them, before and after, with a real parser.
"""
from __future__ import annotations

import re

_PIECE = re.compile(r"""
    (?P<comment> //[^\n]* | /\*.*?\*/ )
  | (?P<text> '(?:[^'\\\n]|\\.)*' | "(?:[^"\\\n]|\\.)*" )
  | (?P<name> [A-Za-z_$][\w$]* )
  | (?P<number> \.?\d(?:[eE][+-]|[\w.])* )
  | (?P<space> \s+ )
  | (?P<other> . )
""", re.X | re.S)
_PATTERN = re.compile(r"/(?![*/])(?:[^\\/\[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+/[a-z]*")
# after these a / begins a pattern, after any other name or number or bracket it divides
_BEFORE = {"return", "typeof", "case", "in", "of", "delete", "void", "throw", "new", "else", "do", "yield", "await", "instanceof"}
_CSS = re.compile(r"""(?P<text>'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|url\([^)]*\))|/\*.*?\*/""", re.S)


def _template(s: str, i: int, out: list[str]) -> int:
    """from the ` at i to behind its end, as it is; the code in it is code"""
    k = i + 1
    while s[k] != "`":
        if s[k] == "\\":
            k += 2
        elif s.startswith("${", k):
            out.append(s[i:k + 2])
            i = k = _code(s, k + 2, out, inside=True)
        else:
            k += 1
    out.append(s[i:k + 1])
    return k + 1


def _code(s: str, i: int, out: list[str], inside: bool = False) -> int:
    """code from i on, to the end or (inside a template) to its own }"""
    deep, last = 0, ""
    while i < len(s):
        c = s[i]
        if c == "`":
            i, last = _template(s, i, out), "`"
            continue
        if c == "/" and s[i + 1:i + 2] not in ("/", "*") and (not last or last in _BEFORE or not (last[-1].isalnum() or last[-1] in "_$)]}`'\"")):
            m = _PATTERN.match(s, i)
            if m:
                out.append(m[0])
                i, last = m.end(), "/pattern/)"
                continue
        m = _PIECE.match(s, i)
        i = m.end()
        if m["comment"]:
            out.append("\n" if "\n" in m[0] else " ")
            continue
        out.append(m[0])
        if m["space"]:
            continue
        last = m[0]
        if inside and c == "{":
            deep += 1
        elif inside and c == "}":
            deep -= 1
            if deep < 0:
                return i
    return i


def _spaces(out: list[str]) -> str:
    """the pieces put together: of the spaces between them one stays, or one new line"""
    said: list[str] = []
    gap = ""
    for q in out:
        if not q.strip():
            gap += q
            continue
        if gap:
            said.append("\n" if "\n" in gap else " ")
            gap = ""
        said.append(q)
    return "".join(said).strip() + "\n"


def script(s: str) -> str:
    out: list[str] = []
    _code(s, 0, out)
    return _spaces(out)


def sheet(s: str) -> str:
    return re.sub(r"\s*\n\s*", "\n", _CSS.sub(lambda m: m["text"] or "", s)).strip() + "\n"


def smaller(name: str, text: str) -> str:
    return script(text) if name.endswith((".js", ".mjs")) else sheet(text) if name.endswith(".css") else text
