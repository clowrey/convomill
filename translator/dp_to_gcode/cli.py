"""Command line / LinuxCNC [FILTER] front end.

    python3 dp2ngc.py PROGRAM [-o OUT.ngc] [--units inch|mm] [--block-delete] ...

G-code goes to stdout (or -o), FILTER_PROGRESS=<n> lines to stderr. Exit status: 0 ok,
1 the program cannot be translated (one-line reason on stderr), 2 usage or file error.
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

from . import Options, translate


def _version():
    """the number of all of ConvoMill: the file VERSION at the top"""
    try:
        return (Path(__file__).resolve().parents[2] / "VERSION").read_text(encoding="utf-8").strip()
    except OSError:
        return "without a number"


class _Parser(argparse.ArgumentParser):
    def error(self, message):   # one line, exit 2
        sys.stderr.write("dp2ngc: %s (try --help)\n" % message)
        sys.exit(2)


def _offset(text):
    """E10=X,Y,Z -> (10, (x, y, z))"""
    try:
        key, vals = text.split("=", 1)
        n = int(key.strip().upper().lstrip("E"))
        nums = tuple(float(v) for v in vals.split(","))
        if not 10 <= n <= 14 or not 1 <= len(nums) <= 3:
            raise ValueError
    except ValueError:
        raise argparse.ArgumentTypeError("expected E10..E14=X,Y,Z, got %r" % text)
    return n, nums


def build_parser():
    ap = _Parser(prog="dp2ngc",
                 description="Translate a ConvoMill conversational program to LinuxCNC "
                             "G-code (usable as a LinuxCNC [FILTER] program).")
    ap.add_argument("program", help="ConvoMill program file")
    ap.add_argument("-o", "--output", help="write the G-code here instead of stdout")
    ap.add_argument("--units", choices=("inch", "mm"), default="inch",
                    help="units at program start (default inch)")
    ap.add_argument("--block-delete", action="store_true",
                    help="block-delete switch on: skip blocks that start with /")
    ap.add_argument("--text-msg", action="store_true",
                    help="Text events as (MSG, ...) operator messages instead of comments")
    ap.add_argument("--offset", action="append", type=_offset, default=[], metavar="E10=X,Y,Z",
                    help="values for work offset E10..E14 (loaded into G59.3 when used)")
    ap.add_argument("--strict-m6", action="store_true",
                    help="warn when conversational (9) T is programmed without M6")
    ap.add_argument("--force", action="store_true",
                    help="write the G-code even when there are errors (exit status stays 1)")
    ap.add_argument("--no-progress", action="store_true", help="no FILTER_PROGRESS lines")
    ap.add_argument("-v", "--verbose", action="store_true",
                    help="print every error, warning and note on stderr")
    ap.add_argument("--version", action="version", version="dp2ngc of ConvoMill " + _version())
    return ap


def main(argv=None):
    args = build_parser().parse_args(argv)
    try:
        with open(args.program, "rb") as f:
            data = f.read()
    except OSError as e:
        sys.stderr.write("dp2ngc: cannot read %s: %s\n" % (args.program, e.strerror or e))
        return 2
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        text = data.decode("latin-1")

    def progress(pct):
        sys.stderr.write("FILTER_PROGRESS=%d\n" % pct)
        sys.stderr.flush()

    opts = Options(units=args.units, block_delete=args.block_delete,
                   name=os.path.basename(args.program), text_msg=args.text_msg,
                   extra_offsets=dict(args.offset),
                   progress=None if args.no_progress else progress,
                   single_t_code=not args.strict_m6)
    result = translate(text, opts)
    if args.verbose:
        for m in result.messages:
            sys.stderr.write("dp2ngc: %s: %s\n" % (m.severity, m))
    if result.errors and not args.force:
        first = result.errors[0]
        more = len(result.errors) - 1
        sys.stderr.write("dp2ngc: %s: %s%s\n" % (
            os.path.basename(args.program), first,
            " (and %d more error%s)" % (more, "s" if more > 1 else "") if more else ""))
        return 1
    if args.output:
        try:
            with open(args.output, "w", encoding="ascii", errors="replace", newline="\n") as f:
                f.write(result.gcode)
        except OSError as e:
            sys.stderr.write("dp2ngc: cannot write %s: %s\n" % (args.output, e.strerror or e))
            return 2
    else:
        out = sys.stdout
        try:
            out.buffer.write(result.gcode.encode("ascii", "replace"))
            out.flush()
        except AttributeError:   # a stdout without a buffer (tests)
            out.write(result.gcode)
    if result.errors:
        first = result.errors[0]
        sys.stderr.write("dp2ngc: %s: %s\n" % (os.path.basename(args.program), first))
        return 1
    return 0
