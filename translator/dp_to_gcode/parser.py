"""Tokeniser for ConvoMill conversational programs (see the format research notes (not in this repository) 1).

    (NAME)                            optional first line: program name, no N
    [/]N<seq>(<event>)<words>$        conversational block ($ or # ends it)
    [/][N<seq>] G1 X1. Y2.            plain EIA line (a line feed ends it)
    END                               end of the load (also E, End, END$): nothing after it counts

The parser only splits the text into blocks and words; it knows nothing about what the
letters mean (that is events.py). It never raises: problems become messages with a line
number, and parsing goes on with the next line. Lower case and spaces are accepted.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from .diagnostics import Diagnostics

# [/] [N<seq>] (<event>[/])   - one character inside the parentheses
_BLOCK_RE = re.compile(
    r"\s*(?P<del>/)?\s*(?:N\s*(?P<seq>\d+(?:\.\d*)?|\.\d+)\s*)?"
    r"\(\s*(?P<ev>[^()\s/])\s*(?P<evslash>/)?\s*\)", re.I)
# The same with a longer text in the parentheses: a malformed event id.
_BAD_EVENT_RE = re.compile(r"\s*/?\s*N\s*[\d.]+\s*\((?P<ev>[^()]*)\)", re.I)
# Program name line: (NAME) with no N, optionally followed by $ or #.
_NAME_RE = re.compile(r"\(\s*(?P<name>[^()]*?)\s*\)\s*[$#]?\s*$")
# End of the load: E, END, End, END$ with no N.
_END_RE = re.compile(r"E(?:ND)?\s*[$#%]?\s*$", re.I)
# Plain EIA line: [/] [N<seq>] then words.
_EIA_HEAD_RE = re.compile(r"\s*(?P<del>/)?\s*(?:[Nn]\s*(?P<seq>\d+(?:\.\d*)?|\.\d+)(?![\d.]))?\s*")
_NUMBER_RE = re.compile(r"([+-]?)\s*(\d+\.?\d*|\.\d+)")
_LOOKS_LIKE_WORD_RE = re.compile(r"\s*[A-Za-z]\s*[+-]?\s*[\d.]")
_TERMINATORS = "$#"


def _cut(text):
    """Text up to the first block terminator ($ or #), and what follows it (or "")."""
    for i, c in enumerate(text):
        if c in _TERMINATORS:
            return text[:i], text[i + 1:].strip()
    return text, ""


@dataclass
class Word:
    letter: str
    value: float
    text: str            # the number as written, e.g. "-.25", "10."
    slash: bool = False  # a "/" right after the number (incremental, or chip break on K)
    col: int = 0         # 0-based column of the letter in the source line

    def __str__(self):
        return "%s%s%s" % (self.letter, self.text, "/" if self.slash else "")


@dataclass
class Block:
    index: int                 # 0-based position in Program.blocks
    line: int                  # 1-based line number in the source text
    raw: str                   # the source line, without the line end
    event: str                 # "0".."9" or a letter; "E" also for plain EIA lines
    seq: str | None = None     # sequence number as written ("1390", "10.5"), None if absent
    deleted: bool = False      # leading "/" (block delete)
    words: list = field(default_factory=list)
    text: str = ""             # body of a Text (T) or EIA block, as written
    trailing: str = ""         # anything after the "$"
    plain_eia: bool = False    # a line with no (event): EIA G-code
    comments: list = field(default_factory=list)  # (...) comments inside an EIA line
    event_slash: bool = False  # "(0/)": a slash after the event code (meaning unknown)

    @property
    def seq_key(self):
        return seq_key(self.seq)

    def get(self, letter):
        """Last word with this letter, or None."""
        for w in reversed(self.words):
            if w.letter == letter:
                return w
        return None

    def all(self, letter):
        return [w for w in self.words if w.letter == letter]

    def has(self, letter):
        return any(w.letter == letter for w in self.words)

    def label(self) -> str:
        """Short name used in messages and output comments: "N1390", "N10.5", "line 7"."""
        return ("N" + self.seq) if self.seq is not None else ("line %d" % self.line)

    def body(self) -> str:
        """The block as written, from the event on, without the "$" and trailing junk."""
        raw = self.raw.strip()
        if self.plain_eia:
            m = _EIA_HEAD_RE.match(raw)
            return _cut(raw[m.end():] if m else raw)[0].strip()
        m = _BLOCK_RE.match(raw)
        if not m:
            return raw
        rest, _ = _cut(raw[m.end():])
        return "(%s%s)%s" % (self.event, "/" if self.event_slash else "", rest.rstrip())


@dataclass
class Program:
    blocks: list = field(default_factory=list)
    diag: Diagnostics = field(default_factory=Diagnostics)
    header: list = field(default_factory=list)    # ignored header lines (line, text)
    name: str | None = None                       # from a (NAME) first line
    name_line: int | None = None
    end_line: int | None = None                   # line of the END/E line, if any
    seq_map: dict = field(default_factory=dict)   # seq_key -> [block indices]

    def find_seq(self, value_text: str):
        """Block index for a sequence-number reference (first match from the start)."""
        lst = self.seq_map.get(seq_key(value_text))
        return lst[0] if lst else None

    def seq_count(self, value_text: str) -> int:
        return len(self.seq_map.get(seq_key(value_text), ()))


def seq_key(text):
    """Comparable key for a sequence number: N10.5 and F10.50 are the same block."""
    if text is None:
        return None
    try:
        return round(float(text) * 1000)
    except ValueError:
        return None


def tokenize_words(s: str, line: int, diag: Diagnostics, *, eia: bool, col0: int = 0,
                   seq: str | None = None):
    """Split "X1.Y-.25K.1/F10." into Words. Returns (words, end, comments, trailing).

    Stops at "$" or "#" (the rest is returned as trailing junk). In EIA mode, (...) comments and
    everything after ";" are comments. Errors are added to diag; the bad character is skipped.
    """
    words, comments = [], []
    i, n = 0, len(s)
    while i < n:
        c = s[i]
        if c in " \t":
            i += 1
            continue
        if c in _TERMINATORS:
            return words, i, comments, s[i + 1:].strip()
        if c == "(":
            close = s.find(")", i)
            if close < 0:
                close = n
            comments.append(s[i + 1:close].strip())
            if not eia:
                diag.warning("comment %r inside a block ignored" % s[i:close + 1], line, seq)
            i = close + 1
            continue
        if eia and c == ";":
            comments.append(s[i + 1:].strip())
            break
        if c.isalpha():
            letter = c.upper()
            j = i + 1
            m = _NUMBER_RE.match(s, j)
            if m is None:
                # allow spaces between the letter and its number
                k = j
                while k < n and s[k] in " \t":
                    k += 1
                m = _NUMBER_RE.match(s, k) if k > j else None
            if m is None:
                diag.error("word %s has no number" % letter, line, seq)
                i = j
                continue
            sign, digits = m.group(1), m.group(2)
            text = sign + digits
            try:
                value = float(text)
            except ValueError:  # pragma: no cover - the regex only matches valid numbers
                diag.error("bad number %r after %s" % (text, letter), line, seq)
                i = m.end()
                continue
            k = m.end()
            slash = False
            while k < n and s[k] in " \t":
                k += 1
            if k < n and s[k] == "/":
                slash = True
                k += 1
            else:
                k = m.end()
            words.append(Word(letter, value, text, slash, col0 + i))
            i = k
            continue
        diag.error("unexpected character %r" % c, line, seq)
        i += 1
    return words, n, comments, ""


def parse(text: str) -> Program:
    """Parse a whole program text into a Program (never raises)."""
    prog = Program()
    diag = prog.diag
    seen_block = False
    lines = text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    for lineno, raw in enumerate(lines, start=1):
        t = raw.strip()
        if not t:
            continue
        if t.startswith("%"):
            diag.note("%% line ignored (not part of the ConvoMill format)", lineno)
            continue
        if _END_RE.match(t):
            prog.end_line = lineno
            rest = [i + 1 for i in range(lineno, len(lines)) if lines[i].strip()]
            if rest:
                diag.warning("%d line%s after the END line ignored (END ends the load), from "
                             "line %d on" % (len(rest), "s" if len(rest) > 1 else "", rest[0]),
                             lineno)
            break
        if not seen_block:
            if t.upper() == "C" and prog.name is None:
                prog.header.append((lineno, t))
                diag.note("line C ignored (catalog marker in files sent back by a classic control)",
                          lineno)
                continue
            nm = _NAME_RE.match(t)
            is_ev_block = bool(_BLOCK_RE.match(t) and any(c in t for c in _TERMINATORS))
            if nm and not is_ev_block and prog.name is None and (not prog.header or _only_c(prog)):
                prog.name, prog.name_line = nm.group("name"), lineno
                if len(prog.name) > 8:
                    diag.note("program name %r is longer than the control's 8 characters"
                              % prog.name, lineno)
                continue
            if nm and not _BLOCK_RE.match(t):
                prog.header.append((lineno, t))
                diag.warning("comment line ignored (the control has no comment lines): %s"
                             % t[:60], lineno)
                continue
        m = _BLOCK_RE.match(t)
        if m:
            blk = _parse_conversational(prog, lineno, raw, t, m)
            seen_block = True
            _add_block(prog, blk)
            continue
        bad = _BAD_EVENT_RE.match(t)
        if bad and any(c in t for c in _TERMINATORS):
            diag.error("bad event (%s): an event is one character, e.g. (0), (1), (T)"
                       % bad.group("ev"), lineno)
            seen_block = True
            continue
        if not seen_block and (t[0] in "O:Pp" or not _LOOKS_LIKE_WORD_RE.match(t.lstrip("/"))):
            prog.header.append((lineno, t))
            diag.note("header line ignored: %s" % t[:60], lineno)
            continue
        if _NAME_RE.match(t):
            diag.warning("comment line ignored (the control has no comment lines): %s" % t[:60],
                         lineno)
            continue
        h = _EIA_HEAD_RE.match(t)
        rest = t[h.end():]
        if rest and not (_LOOKS_LIKE_WORD_RE.match(rest) or rest[0] in "($#;"):
            diag.warning("line ignored: not a ConvoMill block or an EIA line: %s" % t[:60],
                         lineno)
            continue
        seq = h.group("seq")
        if seq is not None and seq.endswith("."):
            seq = seq[:-1]
        words, _end, comments, trailing = tokenize_words(rest, lineno, diag, eia=True,
                                                         col0=len(raw) - len(raw.lstrip()) + h.end(),
                                                         seq=seq)
        blk = Block(index=len(prog.blocks), line=lineno, raw=raw.rstrip(), event="E", seq=seq,
                    deleted=bool(h.group("del")), words=words, text=_cut(rest)[0].strip(),
                    trailing=trailing, plain_eia=True, comments=comments)
        seen_block = True
        _add_block(prog, blk)
    return prog


def _only_c(prog):
    return len(prog.header) == 1 and prog.header[0][1].upper() == "C"


def _parse_conversational(prog, lineno, raw, t, m):
    diag = prog.diag
    ev = m.group("ev").upper()
    seq = m.group("seq")
    if seq is not None and seq.endswith("."):
        seq = seq[:-1]
    rest = t[m.end():]
    blk = Block(index=len(prog.blocks), line=lineno, raw=raw.rstrip(), event=ev, seq=seq,
                deleted=bool(m.group("del")), event_slash=bool(m.group("evslash")))
    if seq is None:
        diag.warning("block without a sequence number N (the control needs one)", lineno,
                     once_key=("no_n",))
    offset = len(raw) - len(raw.lstrip()) + m.end()
    if ev == "T":
        blk.text, blk.trailing = _cut(rest)
        return blk
    if ev == "E":
        blk.text = _cut(rest)[0].strip()
        words, _e, comments, trailing = tokenize_words(rest, lineno, diag, eia=True, col0=offset,
                                                       seq=seq)
        blk.words, blk.comments, blk.trailing = words, comments, trailing
        return blk
    words, _e, _c, trailing = tokenize_words(rest, lineno, diag, eia=False, col0=offset, seq=seq)
    blk.words, blk.trailing = words, trailing
    return blk


def _add_block(prog, blk):
    blk.index = len(prog.blocks)
    prog.blocks.append(blk)
    key = blk.seq_key
    if key is not None:
        prog.seq_map.setdefault(key, []).append(blk.index)
