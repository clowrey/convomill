"""Safe, line-preserving reader/writer and validator for LinuxCNC tool.tbl."""
from __future__ import annotations

import math
import os
import re
import shutil
import tempfile
from pathlib import Path

_EDITED_HEADS = ("T", "P", "D", "Z")


def _fmt_num(val: float) -> str:
    """Format a finite float compactly without scientific notation."""
    if not math.isfinite(val):
        raise ValueError("non-finite number")
    s = f"{float(val):.6f}".rstrip("0").rstrip(".")
    if s in ("", "-0"):
        return "0"
    return s


def _parse_whole(raw, label: str, lo: int, hi: int | None = None) -> tuple[bool, int, str]:
    if isinstance(raw, bool):
        return False, 0, f"{label} must be a whole number"
    if isinstance(raw, int):
        n = int(raw)
    elif isinstance(raw, float):
        if not math.isfinite(raw) or not raw.is_integer():
            return False, 0, f"{label} must be a whole number"
        n = int(raw)
    else:
        s = str(raw).strip()
        if not re.fullmatch(r"[+-]?\d+", s):
            return False, 0, f"{label} must be a whole number"
        n = int(s, 10)
    if n < lo or (hi is not None and n > hi):
        rng = f"{lo}..{hi}" if hi is not None else f">= {lo}"
        return False, 0, f"{label} must be in {rng}"
    return True, n, ""


def _parse_float(raw, label: str, *, nonneg: bool = False) -> tuple[bool, float, str]:
    if isinstance(raw, bool):
        return False, 0.0, f"{label} must be a number"
    s = str(raw).strip()
    try:
        v = float(s)
    except ValueError:
        return False, 0.0, f"{label} must be a number"
    if not math.isfinite(v):
        return False, 0.0, f"{label} must be a finite number"
    if nonneg and v < 0.0:
        return False, 0.0, f"{label} cannot be negative"
    return True, float(v), ""


def validate_tool_fields(req: dict, *, require_tool: bool = True) -> tuple[bool, str, dict]:
    """Validate tool fields from a request dict.

    Returns ``(ok, error_message, {"tool": int, "pocket": int, "diameter": float,
    "z_offset": float, "comment": str})``.
    """
    raw_t = req.get("tool")
    if raw_t is None or (isinstance(raw_t, str) and not raw_t.strip()):
        if require_tool:
            return False, "Tool number (T) is required", {}
        tool = 0
    else:
        ok, tool, err = _parse_whole(raw_t, "Tool number (T)", 1, 999)
        if not ok:
            return False, err, {}

    raw_p = req.get("pocket")
    if raw_p is None or (isinstance(raw_p, str) and not raw_p.strip()):
        pocket = tool
    else:
        ok, pocket, err = _parse_whole(raw_p, "Pocket (P)", 0)
        if not ok:
            return False, err, {}

    raw_d = req.get("diameter")
    if raw_d is None or (isinstance(raw_d, str) and not raw_d.strip()):
        diameter = 0.0
    else:
        ok, diameter, err = _parse_float(raw_d, "Diameter (D)", nonneg=True)
        if not ok:
            return False, err, {}

    raw_z = req.get("z_offset")
    if raw_z is None or (isinstance(raw_z, str) and not raw_z.strip()):
        z_offset = 0.0
    else:
        ok, z_offset, err = _parse_float(raw_z, "Length offset (Z)", nonneg=False)
        if not ok:
            return False, err, {}

    raw_c = req.get("comment")
    comment = "" if raw_c is None else re.sub(r"[\r\n]+", " ", str(raw_c)).strip()

    return True, "", {
        "tool": tool,
        "pocket": pocket,
        "diameter": diameter,
        "z_offset": z_offset,
        "comment": comment,
    }


def _parse_line_tool_num(raw_line: str) -> int | None:
    stripped = raw_line.strip()
    if not stripped or stripped.startswith(";"):
        return None
    body, _, _ = stripped.partition(";")
    for tok in body.split():
        if len(tok) > 1 and tok[0].upper() == "T":
            try:
                t = int(float(tok[1:]))
                return t if t > 0 else None
            except ValueError:
                return None
    return None


def _rewrite_tool_line(
    raw_line: str,
    tool: int,
    pocket: int,
    diameter: float,
    z_offset: float,
    comment: str,
    anew: bool = False,
) -> str:
    """Update T, P, D, Z and ;comment on an existing tool.tbl line, keeping other columns (anew: another tool's, they go)."""
    body, _, _ = raw_line.strip().partition(";")
    vals = {
        "T": f"T{tool}",
        "P": f"P{pocket}",
        "D": f"D{_fmt_num(diameter)}",
        "Z": f"Z{_fmt_num(z_offset)}",
    }
    seen: set[str] = set()
    tokens: list[str] = []
    for tok in body.split():
        head = tok[0].upper()
        if head in vals and len(tok) > 1:
            if head not in seen:
                tokens.append(vals[head])
                seen.add(head)
        elif not anew:
            tokens.append(tok)
    for head in _EDITED_HEADS:
        if head not in seen:
            tokens.append(vals[head])
    line = " ".join(tokens)
    if comment:
        line = f"{line} ;{comment}"
    return line


def _format_new_line(
    tool: int,
    pocket: int,
    diameter: float,
    z_offset: float,
    comment: str,
) -> str:
    line = f"T{tool} P{pocket} D{_fmt_num(diameter)} Z{_fmt_num(z_offset)}"
    if comment:
        line = f"{line} ;{comment}"
    return line


def _read_lines(path: Path) -> list[str]:
    if not path.is_file():
        return []
    return path.read_text(encoding="utf-8", errors="replace").splitlines()


def _atomic_write(path: Path, lines: list[str]) -> None:
    target = path.resolve() if path.is_symlink() else path
    target.parent.mkdir(parents=True, exist_ok=True)
    text = "\n".join(lines)
    if text or lines:
        text += "\n"
    tmp_name = ""
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=str(target.parent),
            prefix=f".{target.name}.",
            suffix=".tmp",
            delete=False,
        ) as fh:
            tmp_name = fh.name
            fh.write(text)
            fh.flush()
            os.fsync(fh.fileno())
        if target.is_file():
            shutil.copymode(target, tmp_name)      # the table stays readable for whoever could read it
            first = target.with_name(target.name + ".original")
            if not first.exists():      # the shop's own table, as it was before this console touched it
                shutil.copy2(target, first)
        os.replace(tmp_name, target)
        tmp_name = ""
    finally:
        if tmp_name:
            try:
                os.unlink(tmp_name)
            except OSError:
                pass


def update_tool(
    path: Path,
    *,
    orig_tool: int,
    tool: int,
    pocket: int,
    diameter: float,
    z_offset: float,
    comment: str,
) -> tuple[bool, str]:
    """Update an existing tool line in place, keeping comments, order, and unedited columns."""
    lines = _read_lines(path)
    idx_orig = None
    existing_nums: set[int] = set()
    for i, ln in enumerate(lines):
        t = _parse_line_tool_num(ln)
        if t is not None:
            existing_nums.add(t)
            if t == orig_tool and idx_orig is None:
                idx_orig = i
    if idx_orig is None:
        return False, f"Tool T{orig_tool} is not in the tool table"
    if tool != orig_tool and tool in existing_nums:
        return False, f"Tool T{tool} already exists"
    lines[idx_orig] = _rewrite_tool_line(lines[idx_orig], tool, pocket, diameter, z_offset, comment)
    _atomic_write(path, lines)
    return True, f"Updated T{tool}"


def add_tool(
    path: Path,
    *,
    tool: int,
    pocket: int,
    diameter: float,
    z_offset: float,
    comment: str,
) -> tuple[bool, str]:
    """Append a new tool line to tool.tbl."""
    lines = _read_lines(path)
    for ln in lines:
        if _parse_line_tool_num(ln) == tool:
            return False, f"Tool T{tool} already exists"
    lines.append(_format_new_line(tool, pocket, diameter, z_offset, comment))
    _atomic_write(path, lines)
    return True, f"Added T{tool}"


def bring_tools(path: Path, rows: list[dict]) -> tuple[bool, str]:
    """A list of tools at once: each takes the line that has its number, or a new one at the end. All of them or none."""
    lines = _read_lines(path)
    at: dict[int, int] = {}
    for i, ln in enumerate(lines):
        t = _parse_line_tool_num(ln)
        if t is not None:
            at.setdefault(t, i)
    for v in rows:
        if v["tool"] in at:
            i = at[v["tool"]]
            lines[i] = _rewrite_tool_line(lines[i], v["tool"], v["pocket"], v["diameter"], v["z_offset"], v["comment"], v.get("anew", False))
        else:
            lines.append(_format_new_line(v["tool"], v["pocket"], v["diameter"], v["z_offset"], v["comment"]))
    _atomic_write(path, lines)
    return True, f"{len(rows)} tool{'' if len(rows) == 1 else 's'} brought in"


def delete_tool(path: Path, *, tool: int) -> tuple[bool, str]:
    """Remove tool line(s) for T<tool> while keeping comments, blank lines, and order."""
    lines = _read_lines(path)
    kept: list[str] = []
    removed = False
    for ln in lines:
        if _parse_line_tool_num(ln) == tool:
            removed = True
            continue
        kept.append(ln)
    if not removed:
        return False, f"Tool T{tool} is not in the tool table"
    _atomic_write(path, kept)
    return True, f"Deleted T{tool}"
