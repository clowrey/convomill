"""ConvoMill conversational program -> LinuxCNC G-code.

    from dp_to_gcode import translate, Options
    result = translate(text, Options(name="BRACKET.DP"))
    result.gcode        # LinuxCNC program
    result.errors       # list of Message (empty when the translation is usable)
    result.warnings
    result.source_map   # one SourceRef (or None) per output line

Pure Python standard library, no file or process access: also runs in Pyodide.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable

from .diagnostics import Message
from .emit import cancel_crc, comment_text
from .executor import Executor, SourceRef
from .parser import parse

__version__ = "0.1.0"
__all__ = ["translate", "Options", "Result", "Message", "SourceRef", "__version__"]


@dataclass
class Options:
    units: str = "inch"            # units at program start: "inch" (G20) or "mm" (G21)
    block_delete: bool = False     # block-delete switch on: skip blocks that start with "/"
    name: str = ""                 # program name for the first output line
    text_msg: bool = False         # Text events as (MSG, ...) instead of plain comments
    extra_offsets: dict = field(default_factory=dict)  # {10: (x, y, z), ...} for E10..E14
    messages_in_output: bool = True  # copy warnings/errors as comments after line 1
    max_depth: int = 16            # Repeat/Subroutine nesting limit
    max_blocks: int = 200000       # expanded block limit (runaway guard)
    progress: Callable | None = None  # called with 0..100 while translating
    single_t_code: bool = True     # T<n> assigns tool + length H<n> + diameter D<n> without M6 warning

    def __post_init__(self):
        if self.units not in ("inch", "mm"):
            raise ValueError("units must be 'inch' or 'mm'")


@dataclass
class Result:
    gcode: str
    errors: list
    warnings: list
    notes: list
    source_map: list               # source_map[i] belongs to output line i + 1
    blocks: list

    @property
    def ok(self) -> bool:
        return not self.errors

    @property
    def messages(self):
        return sorted(self.errors + self.warnings + self.notes,
                      key=lambda m: (m.line is None, m.line or 0))

    def to_dict(self):
        """Plain dict/list form (for JSON or JavaScript)."""
        return {
            "gcode": self.gcode,
            "ok": self.ok,
            "errors": [m.to_dict() for m in self.errors],
            "warnings": [m.to_dict() for m in self.warnings],
            "notes": [m.to_dict() for m in self.notes],
            "source_map": [r.to_dict() if r else None for r in self.source_map],
            "blocks": [{"index": b.index, "line": b.line, "seq": b.seq, "event": b.event,
                        "deleted": b.deleted, "raw": b.raw} for b in self.blocks],
        }


def translate(text: str, options: Options | None = None) -> Result:
    """Translate ConvoMill program text. Never raises for bad programs: see Result.errors."""
    options = options or Options()
    program = parse(text)
    ex = Executor(program, options)
    ex.run()
    if not ex.state.ended and ex.state.crc:
        cancel_crc(ex, program.blocks[-1] if program.blocks else None, "end of program")
    diag = program.diag

    out, refs = [], []

    def add(line, ref=None):
        out.append(line)
        refs.append(ref)

    add("(ConvoMill program %s, translated by convomill %s)"
        % (comment_text(options.name or "unnamed"), __version__))
    if options.messages_in_output:
        for m in sorted(diag.errors + diag.warnings, key=lambda m: (m.line is None, m.line or 0)):
            ref = SourceRef(m.block, m.line, m.seq) if m.line is not None else None
            add("(%s: %s)" % (m.severity, comment_text(str(m), limit=220)), ref)
    add("G17 G40 G49 G80 G90 G91.1 G94")
    add("G20" if options.units == "inch" else "G21")
    if program.name is not None:
        add("(program name %s)" % comment_text(program.name),
            SourceRef(None, program.name_line, None))
    for line, ref in zip(ex.lines, ex.refs):
        add(line, ref)
    if not ex.state.ended:
        add("M2")
    return Result(gcode="\n".join(out) + "\n", errors=diag.errors, warnings=diag.warnings,
                  notes=diag.notes, source_map=refs, blocks=program.blocks)
