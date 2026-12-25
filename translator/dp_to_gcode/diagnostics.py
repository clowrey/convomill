"""Messages (errors, warnings, notes) tied to a ConvoMill source line."""

from __future__ import annotations

from dataclasses import dataclass, field

ERROR = "error"
WARNING = "warning"
NOTE = "note"


@dataclass
class Message:
    severity: str          # "error" | "warning" | "note"
    text: str
    line: int | None = None    # 1-based line in the ConvoMill source
    seq: str | None = None     # sequence number as written ("1390", "10.5"), if any
    block: int | None = None   # block index (0-based) in Program.blocks

    def where(self) -> str:
        if self.line is None:
            return ""
        s = "line %d" % self.line
        if self.seq is not None:
            s += " (N%s)" % self.seq
        return s

    def __str__(self) -> str:
        w = self.where()
        return ("%s: %s" % (w, self.text)) if w else self.text

    def to_dict(self) -> dict:
        return {"severity": self.severity, "text": self.text, "line": self.line,
                "seq": self.seq, "block": self.block}


class TranslationError(Exception):
    """Raised inside the translator to abandon the current block with an error message."""

    def __init__(self, text: str):
        super().__init__(text)
        self.text = text


@dataclass
class Diagnostics:
    messages: list = field(default_factory=list)
    _once: set = field(default_factory=set)

    def add(self, severity, text, line=None, seq=None, block=None, once_key=None):
        if once_key is not None:
            if once_key in self._once:
                return
            self._once.add(once_key)
        self.messages.append(Message(severity, text, line, seq, block))

    def error(self, text, line=None, seq=None, block=None):
        self.add(ERROR, text, line, seq, block)

    def warning(self, text, line=None, seq=None, block=None, once_key=None):
        self.add(WARNING, text, line, seq, block, once_key)

    def note(self, text, line=None, seq=None, block=None, once_key=None):
        self.add(NOTE, text, line, seq, block, once_key)

    @property
    def errors(self):
        return [m for m in self.messages if m.severity == ERROR]

    @property
    def warnings(self):
        return [m for m in self.messages if m.severity == WARNING]

    @property
    def notes(self):
        return [m for m in self.messages if m.severity == NOTE]
