"""Walks the parsed program with a program counter and a call stack.

Subroutine (7) and Repeat (6) events are expanded inline: the executor runs their block
range again (with a Repeat shift/rotation pushed on the transform stack), with guards against
recursion and runaway expansion. Every executed block first emits a (DP ...) comment, so the
output can be mapped back to the ConvoMill source.
"""

from __future__ import annotations

from dataclasses import dataclass

from .diagnostics import TranslationError
from .emit import comment_text, run_event
from .events import EVENT_BY_ID
from .state import State


class Runaway(Exception):
    """Expansion limit reached: translation stops."""


@dataclass
class SourceRef:
    block: int | None          # index in Result.blocks
    line: int | None           # 1-based ConvoMill source line
    seq: str | None            # sequence number as written
    context: str = ""          # "", "rep 2", "sub from N50", "sub from N50 > rep 1"

    def to_dict(self):
        return {"block": self.block, "line": self.line, "seq": self.seq, "context": self.context}


class Executor:
    def __init__(self, program, options):
        self.program = program
        self.options = options
        self.diag = program.diag
        self.state = State(units=options.units)
        self.lines = []
        self.refs = []
        self.cur = None
        self.frames = []
        self.once_keys = set()
        self.expanded = 0
        self._reported = set()
        self._progress = -1

    # --- output and messages ------------------------------------------------------------
    def emit(self, text):
        self.lines.append(text)
        self.refs.append(self.cur)

    def warn(self, blk, text, once=None):
        if once is None:
            once = ("w", blk.index, text)   # the same block repeated: say it once
        self.diag.warning(text, blk.line, blk.seq, blk.index, once_key=once)

    def error(self, blk, text):
        key = (blk.index, text)
        if key in self._reported:
            return
        self._reported.add(key)
        self.diag.error(text, blk.line, blk.seq, blk.index)

    # --- walking ------------------------------------------------------------------------
    def run(self):
        n = len(self.program.blocks)
        try:
            if n:
                self.run_range(0, n - 1, None)
        except Runaway as e:
            self.diag.error(str(e))
        self._report(100)

    def run_range(self, first, last, frame):
        if frame is not None:
            if len(self.frames) >= self.options.max_depth:
                raise TranslationError("Repeat/Subroutine nesting deeper than %d (a recursive "
                                       "call?)" % self.options.max_depth)
            self.frames.append(frame)
        try:
            for idx in range(first, last + 1):
                if self.state.ended:
                    break
                if frame is None:
                    self._report(100 * idx // max(1, last + 1))
                self.exec_block(self.program.blocks[idx])
        finally:
            if frame is not None:
                self.frames.pop()

    def context(self):
        parts = []
        for kind, k, blk in self.frames:
            parts.append("rep %d" % k if kind == "rep" else "sub from %s" % blk.label())
        return " > ".join(parts)

    def exec_block(self, blk):
        ctx = self.context()
        self.cur = SourceRef(blk.index, blk.line, blk.seq, ctx)
        if blk.deleted and self.options.block_delete:
            self.emit(dp_comment(blk, self.frames, skipped=True))
            return
        self.expanded += 1
        if self.expanded > self.options.max_blocks:
            raise Runaway("more than %d blocks after expanding Repeat/Subroutine events: "
                          "stopped (runaway expansion?)" % self.options.max_blocks)
        self.emit(dp_comment(blk, self.frames))
        ev = EVENT_BY_ID.get(blk.event)
        if ev is None:
            self.error(blk, "unknown event (%s)" % blk.event)
            return
        if blk.trailing and not blk.plain_eia:
            self.diag.note("text after $ ignored: %s" % blk.trailing[:60], blk.line, blk.seq,
                           blk.index, once_key=("trail", blk.index))
        try:
            run_event(self, blk, ev)
        except TranslationError as e:
            self.error(blk, e.text)

    def _report(self, pct):
        cb = self.options.progress
        if cb is None:
            return
        pct = max(0, min(100, int(pct)))
        if pct != self._progress:
            self._progress = pct
            cb(pct)


def dp_comment(blk, frames, skipped=False):
    """(DP N1390 <0>X0.5Y-0.25F10.) [rep 2] [sub from N50] - parentheses made safe."""
    head = ("/" if blk.deleted else "") + ("N" + blk.seq if blk.seq is not None
                                          else "line %d" % blk.line)
    body = blk.body()
    suffix = ""
    for kind, k, fblk in frames:
        suffix += " [rep %d]" % k if kind == "rep" else " [sub from %s]" % fblk.label()
    if skipped:
        suffix += " [block delete: skipped]"
    return "(DP %s)" % comment_text("%s %s%s" % (head, body, suffix), limit=240)
