"""What an assistant is making, in words, while its answer is still being written: from a JSON text that has only half arrived.

Only what is closed counts: of  {"dia": 0.6  nobody knows yet whether it is 0.6 or 0.625, so a hole is told of when its last bracket is there."""
from __future__ import annotations

import json
import re
from typing import Any

LINES = 14              # of a part with more, the first and the last ones


def so_far(raw: str) -> Any:
    """The JSON up to the last object that is closed, with what is open around it closed too; None when there is none yet."""
    stack, text, skip, cut, ends = [], False, False, -1, ""
    for i, c in enumerate(raw):
        if text:
            if skip:
                skip = False
            elif c == "\\":
                skip = True
            elif c == '"':
                text = False
        elif c == '"':
            text = True
        elif c in "{[":
            stack.append("}" if c == "{" else "]")
        elif c in "}]" and stack:
            stack.pop()
            if c == "}":
                cut, ends = i + 1, "".join(reversed(stack))
    if cut < 0:
        return None
    try:
        return json.loads(raw[:cut] + ends)
    except ValueError:
        return None


def text_so_far(raw: str, name: str) -> str:
    """The text of a field as far as it is there: "reply", "python"."""
    m = re.search(r'(?<!\\)"' + re.escape(name) + r'"\s*:\s*"((?:[^"\\]|\\.)*)', raw, re.S)
    if not m:
        return ""
    try:
        return json.loads('"' + re.sub(r"\\u[0-9a-fA-F]{0,3}$", "", m[1]) + '"', strict=False)
    except ValueError:
        return ""


def _n(v: Any) -> str:
    return f"{float(v):.4f}".rstrip("0").rstrip(".") if isinstance(v, (int, float)) and not isinstance(v, bool) else str(v or "?")


def _by(v: Any) -> str:
    return " x ".join(_n(x) for x in (v.values() if isinstance(v, dict) else v if isinstance(v, (list, tuple)) else [v]))


def _deep(f: dict) -> str:
    d = f.get("depth")
    return "" if d is None else ", through" if d == "through" else f", {_n(d)} deep"


def feature(f: dict, unit: str) -> str:
    kind = str(f.get("type") or "")
    more = "".join(w for k, w in (("cbore", ", counterbored"), ("csink", ", countersunk")) if f.get(k))
    if kind == "hole":
        n = len(f.get("at") or [])
        return f"{f'{n} holes' if n > 1 else 'Hole'}, {_n(f.get('dia'))} {unit}{_deep(f)}{more}"
    if kind == "bolt_circle":
        return f"{_n(f.get('count'))} holes, {_n(f.get('dia'))} {unit}, on a circle of {_n(f.get('circle_dia'))}{_deep(f)}{more}"
    if kind == "pocket":
        return f"Pocket, {_by(f.get('size'))} {unit}{_deep(f)}"
    if kind == "slot":
        return f"Slot, {_n(f.get('width'))} {unit} wide{_deep(f)}"
    if kind == "ring":
        return f"Round groove, {_n(f.get('inner'))} to {_n(f.get('outer'))} {unit}{_deep(f)}"
    if kind == "step":
        return f"Step at the {' and '.join(str(s) for s in f.get('sides') or [])}, {_n(f.get('width'))} {unit} wide{_deep(f)}"
    if kind == "outside":
        return f"Outline, {_n(f['dia']) + ' ' + unit + ' round' if f.get('dia') else _by(f.get('size')) + ' ' + unit}{_deep(f)}"
    if kind == "face":
        return f"Top taken down{_deep(f)}"
    if kind == "engrave":
        return f"Text: {str(f.get('text') or '')[:40]}"
    return kind.replace("_", " ").capitalize()


SAYS = {"change_plan": "Changing how it is cut", "undo_last_edit": "Taking the last change back", "open_catalog_program": "Opening a program", "renumber_program": "Numbering the lines anew",
        "run_graphics_dry_run": "Starting the simulation", "insert_conversational_block": "Adding a line", "edit_conversational_block": "Changing a line", "delete_conversational_block": "Taking a line out",
        "lookup_builtin_cycles": "Looking up the cycles", "list_catalog_programs": "Looking through the programs", "search_past_sessions": "Looking through earlier chats", "read_past_session": "Reading an earlier chat"}


def call(name: str, args: Any, raw: str = "") -> list[str]:
    """The lines for one tool call; raw: its text so far, for what is one long text (a script, a program). What it can't read it leaves out: these are only words beside the work."""
    try:
        return _call(name, args, raw)
    except (TypeError, ValueError, AttributeError, KeyError):
        return []


def _call(name: str, args: Any, raw: str) -> list[str]:
    args = args if isinstance(args, dict) else {}
    if name == "generate_cad_and_cam_part":
        spec = args.get("part_spec") if isinstance(args.get("part_spec"), dict) else {}
        unit = "mm" if spec.get("units") == "mm" else "in"
        out = [f"Block, {_by(spec['stock'])} {unit}"] if spec.get("stock") else []
        return out + [feature(f, unit) for f in spec.get("features") or [] if isinstance(f, dict)]
    for tool, field, words in (("model_part", "python", "Drawing the part"), ("write_dp_program", "dp_text", "Writing the program")):
        if name == tool:
            rows = text_so_far(raw, field).split("\n")
            n = len([x for x in rows if x.strip()])
            # a script names its sizes at its top: depth = 0.077  # O-ring groove, depth
            named = [m for x in rows[:-1] if tool == "model_part" and (m := re.match(r"\w+ = (-?[\d.]+)\s+# *(\S.*)", x))]
            return [f"{m[2].strip()[:60]}: {m[1]}" for m in named] + [f"{words}, {n} line{'' if n == 1 else 's'} so far" if n else words]
    return [SAYS[name]] if name in SAYS else []


def short(lines: list[str]) -> list[str]:
    return lines if len(lines) <= LINES else [*lines[:LINES - 5], f"{len(lines) - LINES + 1} more", *lines[-4:]]


def answer(raw: str) -> dict:
    """{"lines", "reply"} of the answer that Claude Code writes: {"calls": [{"tool", "args"}], "reply", "done"}"""
    lines: list[str] = []
    told = [str(t) for t in re.findall(r'(?<!\\)"tool"\s*:\s*"([a-z_]+)"', raw)]
    got = so_far(raw)
    had = got.get("calls") if isinstance(got, dict) else None
    calls = [c if isinstance(c, dict) else {} for c in had] if isinstance(had, list) else []
    for i, name in enumerate(told):
        args = calls[i].get("args") if i < len(calls) else None
        lines += call(name, args, raw)
    return {"lines": short(lines), "reply": text_so_far(raw, "reply")}
