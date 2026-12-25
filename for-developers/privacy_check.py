#!/usr/bin/env python3
"""privacy_check.py: fail when a file in the repository holds something private.

Checks every tracked or new (not ignored) file against online-copy/build.py's PRIVATE_PATTERNS (home and
Windows user paths, email addresses, LAN addresses, .local hosts) and the private list in
~/.config/convomill-offline/private-terms.txt (outside the repository; one word per line, or
"re:PATTERN"). The private list is looked for across line ends too. A line marked "privacy: ok" is skipped (the
patterns themselves and the tests that plant examples). Exit status 1 with the hits listed, 0 when clean."""
from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
REPO = folders.REPO
from build import OWN_REPO, PRIVATE_PATTERNS, PRIVATE_TERMS  # noqa: E402


# where a sentence goes on in the next line, with what a comment or a list puts in front of it
LINE_END = re.compile(r"[ \t]*\n[ \t]*(?:(?:#+|//|\*|>|--|;)[ \t]*)?")


def across(text: str, pats: list[re.Pattern]) -> list[tuple[int, str]]:
    """What the patterns find only when lines are read on into the next: [(line number, words)]."""
    parts, joins, at, line = [], [], 0, 0
    pos = 0
    for m in LINE_END.finditer(text):
        parts.append(text[at:m.start()])
        pos += m.start() - at
        line += 1
        joins.append((pos, line))
        parts.append(" ")
        pos += 1
        at = m.end()
    joined = "".join(parts) + text[at:]
    lines = text.split("\n")
    out, k = [], 0
    for m in sorted((m for p in pats for m in p.finditer(joined)), key=lambda m: m.start()):
        while k < len(joins) and joins[k][0] < m.start():
            k += 1
        if k < len(joins) and joins[k][0] < m.end():
            n = joins[k][1]
            if "privacy: ok" not in lines[n - 1] + lines[n]:
                out.append((n, m.group(0)))
    return out


def patterns() -> tuple[list[re.Pattern], list[re.Pattern]]:
    """(all of them, only those from the private list)"""
    pats, own = [re.compile(p) for p in PRIVATE_PATTERNS], []
    if PRIVATE_TERMS.is_file():
        for w in PRIVATE_TERMS.read_text(encoding="utf-8").splitlines():
            w = w.strip()
            if w and not w.startswith("#"):
                own.append(re.compile(w[3:], re.I) if w.startswith("re:") else re.compile(r"(?i)(?<![a-z0-9])" + re.escape(w) + r"(?![a-z0-9])"))
    return pats + own, own


def main() -> int:
    if not PRIVATE_TERMS.is_file():
        print(f"privacy_check: no {PRIVATE_TERMS}; checking the built-in patterns only")
    pats, own = patterns()
    files = [f for f in subprocess.run(["git", "-C", str(folders.REPO), "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
                                       capture_output=True, check=True).stdout.decode().split("\0") if f]
    hits = []
    for rel in files:
        p = REPO / rel
        if not p.is_file():
            continue
        try:
            # (the address of this repository itself may stand anywhere)
            text = rel + "\n" + p.read_text(encoding="utf-8").replace(OWN_REPO, "-" * len(OWN_REPO))
        except UnicodeDecodeError:
            continue
        for pat in pats:
            for m in pat.finditer(text):
                a = text.rfind("\n", 0, m.start()) + 1
                b = text.find("\n", m.end())
                if "privacy: ok" in text[a:b if b >= 0 else None]:
                    continue  # a line that names a pattern on purpose (the checks and their tests)
                hits.append(f"{rel}:{text.count(chr(10), 0, m.start())}: {m.group(0)}")
        hits += [f"{rel}:{n - 1}: {words}" for n, words in across(text, own)]
    for h in hits:
        print(h)
    print(f"privacy_check: {len(files)} files, {len(hits)} hits")
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main())
