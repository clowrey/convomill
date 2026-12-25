"""Data model, ConvoMill conversational block builder, and toolpath previewer.

Pure Python 3 standard library + translator/dp_to_gcode (no GTK dependency) so all
conversational builders, G-code path parsing, and tool table loading are
unit-testable headless.
"""
from __future__ import annotations

import math
import os
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

import folders
TRANSLATOR_DIR = folders.REPO / "translator"

from dp_to_gcode import Options, translate  # noqa: E402


# Integer-coded ConvoMill words (formatted without trailing decimal point unless user types one)
INT_WORDS = frozenset({"G", "M", "T", "S", "E", "C", "D", "P"})


@dataclass(frozen=True)
class FieldSpec:
    letter: str
    label: str
    default: str = ""
    hint: str = ""


@dataclass(frozen=True)
class EventSpec:
    event_id: str
    title: str
    short: str
    fields: tuple[FieldSpec, ...]


EVENT_SPECS: tuple[EventSpec, ...] = (
    EventSpec(
        "0",
        "(0) Position / Drill",
        "0 POS",
        (
            FieldSpec("X", "X Pos", "0.0", "Target / hole X"),
            FieldSpec("Y", "Y Pos", "0.0", "Target / hole Y"),
            FieldSpec("Z", "Z Pos / Depth", "0.5", "Rapid Z or hole bottom when G>0"),
            FieldSpec("G", "Cycle G (0-8)", "0", "0=Rapid 1=Drill 2=Dwell 3=Peck 4=Tap 8=RigidTap"),
            FieldSpec("W", "Ref Z (W)", "", "1st ref plane Z (cycles)"),
            FieldSpec("K", "Peck (K)", "", "Peck depth (G3)"),
            FieldSpec("F", "Feed (F)", "", "Cycle feed"),
        ),
    ),
    EventSpec(
        "1",
        "(1) Linear Mill",
        "1 LIN",
        (
            FieldSpec("X", "End X", "", "Target X"),
            FieldSpec("Y", "End Y", "", "Target Y"),
            FieldSpec("Z", "End Z", "", "Target Z"),
            FieldSpec("F", "Feed (F)", "15.0", "Milling feedrate"),
            FieldSpec("C", "Comp (C)", "", "0=Off 1=Left 2=Right"),
        ),
    ),
    EventSpec(
        "2",
        "(2) Arc Mill",
        "2 ARC",
        (
            FieldSpec("X", "End X", "", "Arc endpoint X"),
            FieldSpec("Y", "End Y", "", "Arc endpoint Y"),
            FieldSpec("Z", "End Z", "", "Optional helix Z"),
            FieldSpec("I", "Center I", "0.0", "Absolute arc center X"),
            FieldSpec("J", "Center J", "0.0", "Absolute arc center Y"),
            FieldSpec("D", "Dir D (0=CW 1=CCW)", "0", "0=CW (G2), 1=CCW (G3)"),
            FieldSpec("F", "Feed (F)", "15.0", "Milling feedrate"),
        ),
    ),
    EventSpec(
        "3",
        "(3) Frame Mill",
        "3 FRM",
        (
            FieldSpec("X", "Width X", "2.0", "X width from start corner"),
            FieldSpec("Y", "Height Y", "1.5", "Y height from start corner"),
            FieldSpec("R", "Corner R", "0.25", "Corner fillet radius"),
            FieldSpec("Z", "Depth Z", "-0.1", "Absolute bottom Z"),
            FieldSpec("W", "Ref Z (W)", "0.1", "Start clearance Z"),
            FieldSpec("G", "Mode (0/7)", "0", "0=Frame, 7=Pocket"),
            FieldSpec("C", "Comp (0/1/2)", "0", "0=Center, 1=Inside/Left, 2=Outside/Right"),
            FieldSpec("D", "Dir (0/1)", "0", "0=CW, 1=CCW"),
            FieldSpec("K", "Step K", "0.1", "Depth per Z pass"),
            FieldSpec("J", "Overlap J", "", "Pocket stepover overlap"),
            FieldSpec("F", "Feed (F)", "12.0", "Milling feedrate"),
            FieldSpec("P", "Plunge P", "6.0", "Plunge feedrate"),
        ),
    ),
    EventSpec(
        "4",
        "(4) Circle Mill",
        "4 CIR",
        (
            FieldSpec("X", "Center X", "1.0", "Circle center X"),
            FieldSpec("Y", "Center Y", "1.0", "Circle center Y"),
            FieldSpec("R", "Radius R", "0.5", "Finished radius"),
            FieldSpec("Z", "Depth Z", "-0.1", "Absolute bottom Z"),
            FieldSpec("W", "Ref Z (W)", "0.1", "Start clearance Z"),
            FieldSpec("G", "Mode (0/7)", "0", "0=Circle contour, 7=Pocket"),
            FieldSpec("C", "Comp (0/1/2)", "1", "0=On line, 1=Left, 2=Right"),
            FieldSpec("D", "Dir (0/1)", "1", "0=CW, 1=CCW"),
            FieldSpec("K", "Step K", "0.1", "Depth per Z pass"),
            FieldSpec("F", "Feed (F)", "12.0", "Milling feedrate"),
            FieldSpec("P", "Plunge P", "6.0", "Plunge feedrate"),
        ),
    ),
    EventSpec(
        "5",
        "(5) Bolt Circle",
        "5 BOLT",
        (
            FieldSpec("X", "Center X", "2.0", "Bolt circle center X"),
            FieldSpec("Y", "Center Y", "2.0", "Bolt circle center Y"),
            FieldSpec("R", "Radius R", "1.0", "Bolt circle radius"),
            FieldSpec("A", "Start Deg A", "0.0", "Angle of 1st hole (deg CCW from +X)"),
            FieldSpec("H", "Holes H", "6", "Number of holes (e.g. 6 or 8.3)"),
            FieldSpec("Z", "Depth Z", "-0.25", "Hole bottom Z"),
            FieldSpec("W", "Ref Z (W)", "0.1", "1st reference plane Z"),
            FieldSpec("G", "Cycle G", "1", "1=Drill, 3=Peck"),
            FieldSpec("K", "Peck K", "0.1", "Peck depth (for G3)"),
            FieldSpec("F", "Feed (F)", "8.0", "Drill feedrate"),
        ),
    ),
    EventSpec(
        "C",
        "(C) Cavity Mill",
        "C CAV",
        (
            FieldSpec("T", "Type T (0/1/2)", "1", "0=Linear, 1=Hemisphere, 2=Toroid"),
            FieldSpec("G", "Mode G", "8", "8=Concave cavity"),
            FieldSpec("X", "Center X", "2.0", "Cavity center X"),
            FieldSpec("Y", "Center Y", "2.0", "Cavity center Y"),
            FieldSpec("Z", "Top Z", "0.0", "Top surface Z"),
            FieldSpec("R", "Radius R", "0.75", "Sphere or toroid ring radius"),
            FieldSpec("D", "Minor R D", "0.25", "Toroid tube radius (T=2)"),
            FieldSpec("I", "Rect X (I)", "", "Linear X width (T=0)"),
            FieldSpec("J", "Rect Y (J)", "", "Linear Y height (T=0)"),
            FieldSpec("L", "Floor Z (L)", "", "Linear floor Z (T=0)"),
            FieldSpec("K", "Step K", "0.05", "Z increment per pass"),
            FieldSpec("W", "Clear Z (W)", "0.5", "Retract clearance Z"),
            FieldSpec("F", "Feed (F)", "10.0", "Feedrate"),
        ),
    ),
    EventSpec(
        "9",
        "(9) Tool / Spindle / M",
        "9 M-FN",
        (
            FieldSpec("M", "M Code", "6", "e.g. 6=Tool, 3=CW, 5=Stop, 8=Flood, 9=CoolOff, 30=End"),
            FieldSpec("T", "Tool T", "3", "Tool number"),
            FieldSpec("S", "RPM S", "", "Spindle speed"),
            FieldSpec("E", "Offset E", "", "Fixture offset 1..9 (G54..G59.3)"),
        ),
    ),
    EventSpec(
        "R",
        "(R) Rotate",
        "R ROT",
        (
            FieldSpec("C", "Angle C", "0.0", "Rotation deg CCW (0=Off)"),
            FieldSpec("X", "Center X", "0.0", "Rotation center X"),
            FieldSpec("Y", "Center Y", "0.0", "Rotation center Y"),
        ),
    ),
    EventSpec(
        "T",
        "(T) Text Comment",
        "T TEXT",
        (
            FieldSpec("TEXT", "Comment", "PART OP", "Descriptive comment"),
        ),
    ),
)

EVENT_SPEC_BY_ID: dict[str, EventSpec] = {spec.event_id: spec for spec in EVENT_SPECS}


def format_dp_word(letter: str, raw_val: str) -> str:
    """Format a single ConvoMill word (supports trailing '/' for incremental or chipbreak)."""
    val = raw_val.strip()
    if not val:
        return ""
    slash = ""
    if val.endswith("/"):
        slash = "/"
        val = val[:-1].strip()
    if not val:
        return ""
    letter_u = letter.upper()
    # Validate numeric body
    num = float(val)
    if letter_u in INT_WORDS and "." not in val:
        return f"{letter_u}{int(round(num))}{slash}"
    if letter_u == "H" and "." not in val:
        return f"H{int(round(num))}{slash}"
    if "." not in val:
        val = f"{val}."
    return f"{letter_u}{val}{slash}"


def format_dp_block(seq: int | str, event_id: str, fields: dict[str, str]) -> str:
    """Format a conversational ConvoMill block: N<seq>(<event>)<words>$."""
    ev = event_id.strip().upper()
    if ev not in EVENT_SPEC_BY_ID:
        raise ValueError(f"Unsupported ConvoMill event id: {event_id!r}")
    seq_str = str(seq).strip()
    if ev == "T":
        txt = fields.get("TEXT", "").strip().upper().replace("$", " ")
        return f"N{seq_str}(T){txt}$"

    spec = EVENT_SPEC_BY_ID[ev]
    parts: list[str] = []
    seen: set[str] = set()
    for fspec in spec.fields:
        val = fields.get(fspec.letter, "")
        w = format_dp_word(fspec.letter, val)
        if w:
            parts.append(w)
        seen.add(fspec.letter)
    # Include any extra header words (e.g. E/S/T/F) passed outside spec order
    for key, val in fields.items():
        ku = key.upper()
        if ku not in seen and ku != "TEXT" and str(val).strip():
            w = format_dp_word(ku, str(val))
            if w:
                parts.append(w)
    if not parts and ev != "0":
        raise ValueError(f"Event ({ev}) needs at least one word")
    return f"N{seq_str}({ev}){''.join(parts)}$"


def default_template_blocks() -> list[str]:
    """Return a starter ConvoMill conversational program."""
    return [
        "N100(T)CONVOMILL DEMO PART$",
        "N101(9)M6T3$",
        "N102(9)M3S2500T3$",
        "N103(9)E1$",
        "N104(0)X0.Y0.Z0.5$",
        "N105(3)X2.Y1.5R0.25Z-0.1W0.1C0D0K0.1F12.P6.$",
        "N106(0)X1.Y0.75Z0.5$",
        "N107(4)X1.Y0.75R0.35Z-0.15W0.1C1D1K0.15F12.P6.$",
        "N108(0)Z1.$",
        "N109(9)M5$",
        "N110(9)M30$",
    ]


def build_dp_program(name: str, blocks: Iterable[str], include_end: bool = True) -> str:
    """Assemble full ConvoMill .dp text from header name and block lines."""
    clean_name = re.sub(r"[()\r\n]", "", (name or "PART").strip().upper()) or "PART"
    lines = [f"({clean_name})"]
    has_end = False
    for blk in blocks:
        s = blk.strip()
        if not s:
            continue
        if s.upper() in ("END", "END$", "E"):
            has_end = True
        lines.append(s)
    if include_end and not has_end:
        lines.append("END")
    return "\n".join(lines) + "\n"


def validate_dp_program(text: str, units: str = "inch", name: str = "PROGRAM.DP", extra_offsets: dict | None = None):
    """Translate ConvoMill program text using translator/dp_to_gcode and return Result.
    extra_offsets: the work offsets a program comes with (its loader's --offset values)."""
    return translate(text, Options(units=units, name=name, extra_offsets=dict(extra_offsets or {})))


@dataclass(frozen=True)
class Segment:
    x0: float
    y0: float
    z0: float
    x1: float
    y1: float
    z1: float
    kind: str  # "rapid" or "feed"
    line: int = 0


@dataclass(frozen=True)
class ToolEntry:
    tool: int
    pocket: int
    diameter: float
    z_offset: float
    comment: str = ""


_WORD_RE = re.compile(r"([A-Za-z])\s*([+-]?(?:\d+\.?\d*|\.\d+))")
_OCALL_RE = re.compile(r"o<\s*(dp_[a-z0-9_]+)\s*>\s*call(.*)", re.I)
_PARAM_RE = re.compile(r"\[([^\]]+)\]")
_COMMENT_RE = re.compile(r"\([^)]*\)")


def _arc_segments(
    x0: float,
    y0: float,
    z0: float,
    x1: float,
    y1: float,
    z1: float,
    i: float,
    j: float,
    k: float,
    plane: int,
    cw: bool,
    line: int,
) -> list[Segment]:
    """Subdivide an arc/helix move into straight preview segments."""
    steps_min = 12
    segs: list[Segment] = []
    if plane == 17:
        cx, cy = x0 + i, y0 + j
        a0 = math.atan2(y0 - cy, x0 - cx)
        a1 = math.atan2(y1 - cy, x1 - cx)
        r = math.hypot(x0 - cx, y0 - cy)
        if r < 1e-6:
            return [Segment(x0, y0, z0, x1, y1, z1, "feed", line)]
        da = a1 - a0
        if cw:
            while da >= 0:
                da -= 2 * math.pi
            if abs(da) < 1e-6 and math.hypot(x1 - x0, y1 - y0) < 1e-5:
                da = -2 * math.pi
        else:
            while da <= 0:
                da += 2 * math.pi
            if abs(da) < 1e-6 and math.hypot(x1 - x0, y1 - y0) < 1e-5:
                da = 2 * math.pi
        n = max(steps_min, int(abs(da) / (math.pi / 16)) + 1)
        px, py, pz = x0, y0, z0
        for s in range(1, n + 1):
            t = s / n
            ang = a0 + da * t
            nx = cx + r * math.cos(ang)
            ny = cy + r * math.sin(ang)
            nz = z0 + (z1 - z0) * t
            segs.append(Segment(px, py, pz, nx, ny, nz, "feed", line))
            px, py, pz = nx, ny, nz
        return segs
    # Fallback for G18/G19: simple chord
    return [Segment(x0, y0, z0, x1, y1, z1, "feed", line)]


def _preview_dp_subroutine(
    sub_name: str, args: list[float], x0: float, y0: float, z0: float, line: int
) -> tuple[list[Segment], float, float, float]:
    """Generate clean visual toolpath preview segments for linuxcnc/subroutines/dp_*.ngc calls."""
    segs: list[Segment] = []
    name = sub_name.lower()
    if name == "dp_hole" and len(args) >= 4:
        # #1 cyc, #2 x, #3 y, #4 z, #5 r1
        hx, hy, hz = args[1], args[2], args[3]
        r1 = args[4] if len(args) > 4 else z0
        segs.append(Segment(x0, y0, z0, hx, hy, z0, "rapid", line))
        segs.append(Segment(hx, hy, z0, hx, hy, r1, "rapid", line))
        segs.append(Segment(hx, hy, r1, hx, hy, hz, "feed", line))
        segs.append(Segment(hx, hy, hz, hx, hy, z0, "rapid", line))
        return segs, hx, hy, z0

    if name == "dp_frame" and len(args) >= 6:
        # #1 w, #2 h, #3 corner_r, #4 x0, #5 y0, #6 z_bot, #7 r1
        w, h, _, fx, fy, fz = args[:6]
        r1 = args[6] if len(args) > 6 else 0.1
        pts = [(fx, fy), (fx + w, fy), (fx + w, fy + h), (fx, fy + h), (fx, fy)]
        segs.append(Segment(x0, y0, z0, fx, fy, max(z0, r1), "rapid", line))
        segs.append(Segment(fx, fy, max(z0, r1), fx, fy, fz, "feed", line))
        px, py = fx, fy
        for nx, ny in pts[1:]:
            segs.append(Segment(px, py, fz, nx, ny, fz, "feed", line))
            px, py = nx, ny
        segs.append(Segment(px, py, fz, px, py, max(z0, r1), "rapid", line))
        return segs, px, py, max(z0, r1)

    if name == "dp_circle" and len(args) >= 5:
        # #1 cx, #2 cy, #3 rad, #4 z_bot, #5 r1
        cx, cy, rad, cz, r1 = args[:5]
        if rad <= 0:
            return segs, x0, y0, z0
        sx, sy = cx + rad, cy
        segs.append(Segment(x0, y0, z0, sx, sy, max(z0, r1), "rapid", line))
        segs.append(Segment(sx, sy, max(z0, r1), sx, sy, cz, "feed", line))
        segs.extend(_arc_segments(sx, sy, cz, sx, sy, cz, -rad, 0.0, 0.0, 17, False, line))
        segs.append(Segment(sx, sy, cz, sx, sy, max(z0, r1), "rapid", line))
        return segs, sx, sy, max(z0, r1)

    if name == "dp_bolt_circle" and len(args) >= 8:
        # #1 cx, #2 cy, #3 rad, #4 a0, #5 n_decl, #6 n_proc, #7 cyc, #8 z_bot, #9 r1
        cx, cy, rad, a0, n_decl, n_proc, _, hz = args[:8]
        r1 = args[8] if len(args) > 8 else max(z0, 0.1)
        count = max(1, int(round(n_proc or n_decl)))
        decl = max(count, int(round(n_decl)))
        px, py, pz = x0, y0, z0
        for idx in range(count):
            ang = math.radians(a0 + idx * (360.0 / decl))
            hx = cx + rad * math.cos(ang)
            hy = cy + rad * math.sin(ang)
            segs.append(Segment(px, py, pz, hx, hy, max(pz, r1), "rapid", line))
            segs.append(Segment(hx, hy, max(pz, r1), hx, hy, hz, "feed", line))
            segs.append(Segment(hx, hy, hz, hx, hy, max(pz, r1), "rapid", line))
            px, py, pz = hx, hy, max(pz, r1)
        return segs, px, py, pz

    if name in ("dp_cavity_rect", "dp_cavity_hemi", "dp_cavity_toroid") and len(args) >= 5:
        cx, cy = args[0], args[1]
        ztop = args[2]
        rad = abs(args[3])
        if name == "dp_cavity_rect":
            w, h = abs(args[3]), abs(args[4])
            fz = args[5] if len(args) > 5 else ztop - 0.1
            pts = [(cx - w / 2, cy - h / 2), (cx + w / 2, cy - h / 2),
                   (cx + w / 2, cy + h / 2), (cx - w / 2, cy + h / 2),
                   (cx - w / 2, cy - h / 2)]
            segs.append(Segment(x0, y0, z0, pts[0][0], pts[0][1], max(z0, ztop + 0.1), "rapid", line))
            for (ax, ay), (bx, by) in zip(pts, pts[1:]):
                segs.append(Segment(ax, ay, fz, bx, by, fz, "feed", line))
            return segs, pts[-1][0], pts[-1][1], max(z0, ztop + 0.1)
        sx, sy = cx + max(0.1, rad), cy
        segs.append(Segment(x0, y0, z0, sx, sy, max(z0, ztop + 0.1), "rapid", line))
        segs.extend(_arc_segments(sx, sy, ztop, sx, sy, ztop, -max(0.1, rad), 0.0, 0.0, 17, False, line))
        return segs, sx, sy, max(z0, ztop + 0.1)

    return segs, x0, y0, z0


def parse_gcode_segments(gcode_text: str) -> list[Segment]:
    """Parse translated or raw LinuxCNC G-code into preview 3D segments."""
    x = y = z = 0.0
    motion = 0  # 0 rapid, 1 linear, 2 cw, 3 ccw
    plane = 17
    abs_mode = True
    segs: list[Segment] = []

    for lno, raw_line in enumerate(gcode_text.splitlines(), 1):
        clean = _COMMENT_RE.sub("", raw_line).strip()
        if not clean or clean.startswith(";"):
            continue
        semi = clean.find(";")
        if semi >= 0:
            clean = clean[:semi].strip()
        if not clean:
            continue

        # ConvoMill O-word subroutine call preview
        om = _OCALL_RE.search(clean)
        if om:
            sub_name = om.group(1)
            raw_args = _PARAM_RE.findall(om.group(2))
            num_args: list[float] = []
            valid = True
            for a in raw_args:
                try:
                    num_args.append(float(a))
                except ValueError:
                    valid = False
                    break
            if valid:
                sub_segs, x, y, z = _preview_dp_subroutine(sub_name, num_args, x, y, z, lno)
                segs.extend(sub_segs)
            continue

        if clean.lower().startswith("o<"):
            continue

        words: list[tuple[str, float]] = []
        for m in _WORD_RE.finditer(clean):
            words.append((m.group(1).upper(), float(m.group(2))))
        if not words:
            continue

        has_axis = any(k in ("X", "Y", "Z") for k, _ in words)
        g_codes = [int(round(v)) for k, v in words if k == "G"]
        for g in g_codes:
            if g in (0, 1, 2, 3):
                motion = g
            elif g in (17, 18, 19):
                plane = g
            elif g == 90:
                abs_mode = True
            elif g == 91:
                abs_mode = False

        # Ignore G10 offset/setup lines or G53/G92 without motion preview distortion
        if any(g in (10, 92) for g in g_codes):
            continue

        nx, ny, nz = x, y, z
        iv = jv = kv = 0.0
        for k, v in words:
            if k == "X":
                nx = v if abs_mode else x + v
            elif k == "Y":
                ny = v if abs_mode else y + v
            elif k == "Z":
                nz = v if abs_mode else z + v
            elif k == "I":
                iv = v
            elif k == "J":
                jv = v
            elif k == "K":
                kv = v

        if not has_axis:
            continue

        if motion == 0:
            if abs(nx - x) > 1e-6 or abs(ny - y) > 1e-6 or abs(nz - z) > 1e-6:
                segs.append(Segment(x, y, z, nx, ny, nz, "rapid", lno))
        elif motion == 1:
            if abs(nx - x) > 1e-6 or abs(ny - y) > 1e-6 or abs(nz - z) > 1e-6:
                segs.append(Segment(x, y, z, nx, ny, nz, "feed", lno))
        elif motion in (2, 3):
            segs.extend(_arc_segments(x, y, z, nx, ny, nz, iv, jv, kv, plane, motion == 2, lno))

        x, y, z = nx, ny, nz

    return segs


def load_program_segments(path: str | os.PathLike, units: str = "inch") -> tuple[list[Segment], str]:
    """Load either a .dp or .ngc program and return (segments, display_source_text)."""
    p = Path(path)
    text = p.read_text(encoding="utf-8", errors="replace")
    if p.suffix.lower() == ".dp":
        res = translate(text, Options(units=units, name=p.name))
        return parse_gcode_segments(res.gcode), text
    return parse_gcode_segments(text), text


def project_point(x: float, y: float, z: float, view: str) -> tuple[float, float]:
    """Project 3D machine coordinates into 2D screen-space axes (Y points up before viewport flip)."""
    v = view.upper()
    if v == "XZ":
        return x, z
    if v == "YZ":
        return y, z
    if v == "ISO":
        # Classic isometric tilt (+X down-right, +Y up-right, +Z up)
        px = 0.8660254 * x - 0.8660254 * y
        py = 0.5 * x + 0.5 * y + z
        return px, py
    return x, y


def read_tool_table(path: str | os.PathLike) -> list[ToolEntry]:
    """Parse a LinuxCNC tool.tbl file into sorted ToolEntry rows."""
    p = Path(path)
    if not p.is_file():
        return []
    entries: list[ToolEntry] = []
    for raw in p.read_text(encoding="utf-8", errors="replace").splitlines():
        line = raw.strip()
        if not line or line.startswith(";"):
            continue
        body, _, comment = line.partition(";")
        tool = pocket = 0
        diam = zoff = 0.0
        for tok in body.split():
            head, num = tok[0].upper(), tok[1:]
            if not num:
                continue
            try:
                if head == "T":
                    tool = int(float(num))
                elif head == "P":
                    pocket = int(float(num))
                elif head == "D":
                    diam = float(num)
                elif head == "Z":
                    zoff = float(num)
            except ValueError:
                continue
        if tool > 0:
            entries.append(ToolEntry(tool=tool, pocket=pocket, diameter=diam, z_offset=zoff,
                                     comment=comment.strip()))
    return entries
