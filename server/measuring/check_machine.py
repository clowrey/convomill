"""Check the machine: guided measurements of the mill itself, for somebody who has just put an old one on LinuxCNC, and again once a year.
Which checks there are, their steps, the moves in between, and what was found, with its date. The sums are in check_sums.py, the program of
the test ring in check_ring.py, the page's side in page/get-ready/next_check.js, which shows what is said here and knows nothing of its own.

What moves: one axis at a time, slowly, inside the soft limits, and only as long as somebody holds the button. The page says so ten times a
second; when that stops for HOLD_S, or any stop of the console comes, LinuxCNC is told to stop at once (Held below, a touch_probe.Rig). A move is begun again from its start then, so a place is always come to from the side that is asked for. With a
touch probe every move that may meet something is a probing move, as in touch_probe.py. The spindle turns only while the button is held.

What it says about LinuxCNC's configuration is text: the file, the line, the old value, the new one and the reason. It writes no such file.

The page asks GET /api/check, and says {"do": ...} to POST /api/check:
  begin   {kind, opts, mm}       zero    the indicator reads 0 here       go   the moves of this step       hold, let   the button
  type    {values}: what was read, and on to the next step               back, end                         forget {id}: a result
  ring    {opts, mm}: the test ring's program into the list, and loaded

Lengths in inches, places on the machine. Results are kept by the machine's INI file. Tried on LinuxCNC's own motion with a mill that has
known faults (tests/linuxcnc/run-machine-check.sh), never yet on a real machine.
"""
from __future__ import annotations

import json
import math
import re
import sys
import threading
import time
from pathlib import Path
from typing import Callable

import check_ring
import check_sums as sums
from check_sums import Show
from ini_file import ini_text, ini_value
from touch_probe import Cycle, Halt, Rig

HOLD_S = 0.4                     # the button's word is good for so long
GO, SLOW, NEAR = 20.0, 4.0, 0.1         # inches a minute: from place to place, and the last bit before a place
ROOM = 0.3                       # beside the block, to put it in and take it out
BESIDE = 0.0005                  # the other axes may not have moved by more
KEPT = 400                       # results of a machine
LET_GO = "You let go"
NO_MACHINE = "This needs a machine: LinuxCNC has to be behind this page. Here you can only read what the checks are."

AXIS = {"key": "axis", "label": "Axis", "pick": [["X", "X"], ["Y", "Y"], ["Z", "Z"]], "default": "X"}
PUSH = {"key": "push", "label": "Which way pushes the indicator in?", "pick": [["+", "+"], ["-", "−"]], "default": "+", "axis": True, "how": ["indicator"]}
WAY = {"key": "push", "label": "Which way is the block from the tip?", "pick": [["+", "+"], ["-", "−"]], "default": "+", "axis": True, "how": ["probe"]}
HOWS = {"indicator": "Dial indicator", "probe": "Touch probe", "rule": "Steel rule"}


def _len(key, label, default, least, most, **more) -> dict:
    """mm: the round number that is offered in millimetres"""
    return {"key": key, "label": label, "type": "len", "default": default, "least": least, "most": most, **more}


def _whole(key, label, default, least, most, **more) -> dict:
    return {"key": key, "label": label, "type": "whole", "default": default, "least": least, "most": most, **more}


# in the order somebody would do them: what spoils the others first, the ring that shows all of it last
CHECKS = [
    {"kind": "again", "name": "The same place again", "why": "Does it come back to the same place each time? If something is loose, the other checks mean little: so this one first.",
     "need": "A dial indicator on a firm stand, or the touch probe and a block.", "hows": ["indicator", "probe"],
     "fields": [AXIS, PUSH, WAY, _whole("times", "How often", 10, 5, 20)]},
    {"kind": "lost", "name": "Lost motion (backlash)", "why": "How much an axis loses when it turns round. It makes round things lumpy and sizes wrong.",
     "need": "A dial indicator on a firm stand, or the touch probe and a block.", "hows": ["indicator", "probe"],
     "fields": [AXIS, PUSH, WAY, _len("past", "Goes past the place by", 0.04, 0.01, 0.25, mm=1, how=["indicator"]), _whole("times", "How often", 4, 3, 10)]},
    {"kind": "scale", "name": "Does it go as far as it says?", "why": "An axis that goes 2.994 when it is told 3.000 makes every part too small.",
     "need": "A block of a known length (a 1-2-3 block, a gauge block), something square to lay it against, and an indicator or the touch probe. A steel rule shows only big errors.", "hows": ["indicator", "probe", "rule"],
     "fields": [AXIS, PUSH, WAY, {**PUSH, "label": "Which way do the rule's numbers grow?", "how": ["rule"]}, _len("length", "Length of the block", 3.0, 0.5, 24, mm=75, how=["indicator", "probe"]), _len("way", "How far to go along the rule", 10.0, 2, 60, mm=250, how=["rule"]), _whole("times", "How often", 3, 3, 8)]},
    {"kind": "square", "name": "Are X and Y square?", "why": "If not, every rectangle comes out a little slanted.",
     "need": "A good square, or a block with square sides, and an indicator or the touch probe. It is turned over once, so its own error drops out.", "hows": ["indicator", "probe"],
     "fields": [_len("along", "How far to go along X", 4.0, 1, 24, mm=100), _len("deep", "How far to go along Y", 4.0, 1, 24, mm=100), {"key": "turn", "label": "Turn it over", "pick": [["yes", "Yes"], ["no", "No, I trust it"]], "default": "yes"}]},
    {"kind": "tram", "name": "Does the head stand straight?", "why": "A head that leans leaves steps and hollows on a faced surface, and holes that lean.",
     "need": "An indicator on an arm in the spindle, and a flat plate if the table is worn. Nothing moves by itself: you turn the spindle by hand.", "hows": ["indicator"],
     "fields": [_len("across", "How wide is the circle it sweeps", 10.0, 2, 30, mm=250), _len("cutter", "Your widest face mill", 3.0, 0.25, 12, mm=80)]},
    {"kind": "spindle", "name": "Does the spindle turn as fast as it is told?", "why": "Too fast burns cutters, too slow breaks them.",
     "need": "A tachometer. Where LinuxCNC gets the speed from the spindle it is filled in for you.", "hows": ["indicator"],
     "fields": [{"key": "gears", "label": "Gears", "pick": [["both", "High and low"], ["", "Only one"]], "default": ""},
                _whole("s1", "Slow, rpm", 500, 20, 60000), _whole("s2", "Middle, rpm", 1200, 20, 60000), _whole("s3", "Fast, rpm", 2200, 20, 60000),
                _whole("l1", "Low gear, slow, rpm", 80, 10, 60000, only=["gears", "both"]), _whole("l2", "Low gear, middle, rpm", 200, 10, 60000, only=["gears", "both"]), _whole("l3", "Low gear, fast, rpm", 350, 10, 60000, only=["gears", "both"]),
                {"key": "clear", "label": "The indicator, the probe and the cutter are out of the spindle, and nothing touches it", "type": "yes"}]},
    {"kind": "ring", "name": "Is a milled ring round?", "why": "The proof of all of it: a ring, cut both ways round. Its shape shows which of the errors above is left.",
     "need": "A square block, an end mill, and a micrometer or good calipers.", "hows": ["indicator"],
     "fields": [_len("dia", "The ring, across", 2.5, 1, 8, mm=60), _len("cutter", "The end mill it was cut with, across", 0.5, 0.2, 1.1, mm=12)],
     "make": [_whole("tool", "End mill, tool number", 1, 1, 999), _len("dia", "The ring, across", 2.5, 1, 8, mm=60), _len("block", "The block, each side", 2.75, 1.1, 10, mm=66), _len("high", "Each band, high", 0.2, 0.1, 0.5, mm=5),
              {"key": "stuff", "label": "Made of", "pick": [["aluminium", "Aluminium"], ["steel", "Steel"], ["plastic", "Plastic"]], "default": "aluminium"}]},
]
BY_KIND = {c["kind"]: c for c in CHECKS}


def fields_of(kind: str, how: str, which: str = "fields") -> list[dict]:
    return [f for f in BY_KIND[kind].get(which, []) if how in f.get("how", [how])]


def checked(kind, opts, which: str = "fields") -> tuple[dict | None, str]:
    """(the numbers and choices of a check, "") or (None, why not)"""
    if kind not in BY_KIND or not isinstance(opts, dict):
        return None, "Which check?"
    how = opts.get("how", BY_KIND[kind]["hows"][0])
    if how not in BY_KIND[kind]["hows"]:
        return None, "Measured with what?"
    out = {"how": how}
    for f in fields_of(kind, how, which):
        v = opts.get(f["key"], f.get("default"))
        if "only" in f and out.get(f["only"][0]) != f["only"][1]:
            continue
        if "pick" in f:
            if v not in [p[0] for p in f["pick"]]:
                return None, f"{f['label']}: which one?"
        elif f["type"] == "yes":
            if v is not True:
                return None, "First make sure of it, then tick the box: " + f["label"][0].lower() + f["label"][1:]
        elif isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not f["least"] - 1e-9 <= v <= f["most"] + 1e-9 or (f["type"] == "whole" and v != int(v)):
            inch = Show(opts.get("mm") is True)
            say = inch.size if f["type"] == "len" else (lambda x: f"{x:g}")
            return None, f"{f['label']}: from {say(f['least'])} to {say(f['most'])}"
        out[f["key"]] = int(v) if f.get("type") == "whole" else v
    return out, ""


# ---------------------------------------------------------------------- the machine's file, only read
def joints_of(ini, axis: str) -> list[int]:
    """Which joints drive this axis: [KINS] KINEMATICS says it (trivkins coordinates=XYYZ), else they are in the order X, Y, Z"""
    m = re.search(r"coordinates\s*=\s*([A-Za-z]+)", ini_value(ini, "KINS", "KINEMATICS") or "")
    letters = (m[1] if m else re.sub(r"\s", "", ini_value(ini, "TRAJ", "COORDINATES") or "XYZ")).upper()
    return [i for i, a in enumerate(letters) if a == axis] or ["XYZ".index(axis)]


def _number(text) -> float | None:
    try:
        return float(str(text).split()[0])
    except (ValueError, IndexError):
        return None


def section(ini, name: str) -> dict:
    """KEY -> value of one section, the first of each"""
    out, here = {}, False
    try:
        lines = ini_text(ini).splitlines()
    except (OSError, TypeError):
        return out
    for line in lines:
        line = line.strip()
        if line.startswith("["):
            here = line[1:].split("]")[0].strip() == name
        elif here and line and line[0] not in "#;" and "=" in line:
            k, _, v = line.partition("=")
            out.setdefault(k.strip(), v.strip())
    return out


def lines_to_change(ini, axis: str, change: list[dict], metric: bool) -> list[dict]:
    """What check_sums proposes, as lines of this machine's file: [{file, path, section, what, old, new, why}]. new "": what to do is in why"""
    out, path, k = [], Path(str(ini or "")), 25.4 if metric else 1.0
    base = {"file": path.name, "path": str(path)}
    for c in change:
        if c["what"] == "BACKLASH":
            for j in joints_of(ini, axis):
                has = section(ini, f"JOINT_{j}")
                if has.get("COMP_FILE"):
                    out.append({**base, "section": f"[JOINT_{j}]", "what": "COMP_FILE", "old": has["COMP_FILE"], "new": "", "why": "This joint has a compensation file, and then LinuxCNC does not look at BACKLASH: measure anew what is in that file"})
                    continue
                out.append({**base, "section": f"[JOINT_{j}]", "what": "BACKLASH", "old": has.get("BACKLASH", "not there"), "new": f"{c['new'] * k:.{3 if metric else 4}f}", "why": c["why"]})
        elif c["what"] == "SCALE":
            for j in joints_of(ini, axis):
                has = {n: v for n, v in section(ini, f"JOINT_{j}").items() if re.fullmatch(r"(?:\w+_)?SCALE", n) and n != "OUTPUT_SCALE" and _number(v)}
                for n, v in has.items():
                    out.append({**base, "section": f"[JOINT_{j}]", "what": n, "old": v, "new": f"{_number(v) * c['by']:.10g}" if abs(_number(v)) < 1000 else f"{_number(v) * c['by']:.1f}", "why": c["why"]})
                if not has:
                    out.append({**base, "section": f"[JOINT_{j}]", "what": "SCALE", "old": "not there", "new": "", "why": f"{c['why']}. This file has no SCALE for it: the steps or counts in {'a millimetre' if metric else 'an inch'}, wherever they are set, have to become {c['by']:.5f} times what they are"})
        else:
            has = section(ini, "SPINDLE_0")
            if c.get("new"):
                out.append({**base, "section": "[SPINDLE_0]", "what": c["what"], "old": has.get(c["what"], ""), "new": f"{c['new']:.6g}", "why": c["why"]})
            else:
                out.append({**base, "section": "", "what": "The spindle's scale", "old": "", "new": "", "why": f"{c['why']}. The number that makes the inverter's signal out of the speed, in the file that connects the spindle (HAL), has to become {c['by']:.4f} times what it is"})
    return out


def machine_facts(ini, metric: bool) -> dict:
    k, out = 25.4 if metric else 1.0, {}
    for axis in "XYZ":
        b = _number(section(ini, f"JOINT_{joints_of(ini, axis)[0]}").get("BACKLASH"))
        out[axis] = b / k if b is not None else None
    hz = section(ini, "SPINDLE_0")
    out["gears"] = {"high": _number(hz.get("HZ_PER_RPM_HI")), "low": _number(hz.get("HZ_PER_RPM_LO"))}
    return out


# ---------------------------------------------------------------------- the steps of a check
def word(sign: int) -> str:
    return "+" if sign > 0 else "−"


READ = [{"key": "r", "label": "How far is the hand from 0, and which way?", "type": "reading"}]


def steps(kind: str, o: dict, show: Show) -> list[dict]:
    """[{say, note, zero: the button that takes this place, hold: the one that is held, go: a list of moves or the name of a cycle, then: the
    button when they are done, ask}]. A move: (axis, how far from the place that was taken, inches a minute). judge() makes sense of the answers"""
    a, p = o.get("axis", "X"), 1 if o.get("push", "+") == "+" else -1
    out: list[dict] = []

    def come(side: int, away: float, at: float = 0.0):
        """to the place, coming the way of `side`"""
        way = [(a, at - side * away, GO)] if away > 1e-9 else []
        return [*way, *([(a, at - side * NEAR, GO)] if away > NEAR else []), (a, at, SLOW)]
    if o["how"] == "probe":
        touch = f"Jog the tip to within {show.about(0.4)} of the block, below its top, the block on the {a}{word(p)} side of it."
        if kind == "again":
            out.append({"say": touch, "note": f"It touches the block {o['times']} times and lets go again.", "hold": "Hold: it touches", "go": "again"})
        if kind == "lost":
            out.append({"say": touch, "note": f"It touches the block {o['times']} times, and each time goes back slowly until the probe lets go.", "hold": "Hold: it touches", "go": "lost"})
        if kind == "scale":
            out.append({"say": f"Clamp something square on the table, to lay the block against. {touch[:-1].replace('of the block', 'of that').replace('the block on', 'that on')}. The block is not there yet.", "hold": "Hold: it touches", "go": "stop"})
            for i in range(o["times"]):
                out.append({"say": f"Lay the block against it, flat and clean: {show.size(o['length'])} along {a}.", "hold": "Hold: it touches the block", "go": "block"})
                out.append({"say": "Take the block away again.", "hold": "Hold: it goes on to touch without it", "go": "stop"})
        if kind == "square":
            for turned in range(2 if o["turn"] == "yes" else 1):
                side, way = ("RIGHT", "−") if turned else ("LEFT", "+")
                lie = "Turn the block over like the page of a book, left to right: what was on top is below now, and the front stays the front. Clamp it again." if turned else "Clamp the block with its sides about along X and Y. Mark its front and its top."
                out.append({"say": f"{lie} Then jog the tip in front of it, near the left end, within {show.about(0.4)} and below its top.", "note": f"It touches the front, goes {show.size(o['along'])} to the right, touches again; twice.", "hold": "Hold: it touches the front", "go": "front"})
                out.append({"say": f"Jog the tip to the {side} of it, near the front end, within {show.about(0.4)} and below its top.", "note": f"It touches the side (X{way}), goes {show.size(o['deep'])} to the back, touches again; twice.", "hold": "Hold: it touches the side", "go": "right" if turned else "left"})
        return out
    if kind in ("again", "lost") or (kind == "scale" and o["how"] == "indicator"):
        room = o.get("past", 0.02)
        out.append({"say": f"Put the indicator so that the {a} axis pushes on it, square to it, on a firm stand: on the table against the spindle, or in the spindle against something clamped down. Jog until it is pushed in by {show.about(max(0.02, room) + 0.01)} or so.", "note": f"It must have room for {show.size(room)} more." if kind == "lost" else "", "zero": "It is pushed in"})
    if kind == "again":
        out.append({"say": "First it comes to the place from the side it will always come from. Then turn the dial to 0.", "hold": "Hold: it goes away and comes back", "go": come(p, 0.5), "then": "It reads 0 now"})
        for i in range(o["times"]):
            out.append({"say": f"Time {i + 1} of {o['times']}.", "hold": "Hold: it goes away and comes back", "go": come(p, 0.5), "ask": READ})
    if kind == "lost":
        out.append({"say": "Now it comes to the place from one side. Then turn the dial to 0.", "hold": "Hold: it goes there", "go": come(p, o["past"]), "then": "It reads 0 now"})
        for i in range(o["times"]):
            for side in ((1, -1) if i % 2 == 0 else (-1, 1)):
                out.append({"say": f"Round {i + 1} of {o['times']}: from the {a}{word(-side)} side.", "hold": f"Hold: it comes from {a}{word(-side)}", "go": come(side, o["past"]), "ask": READ, "side": side})
    if kind == "scale" and o["how"] == "indicator":
        n = o["length"]
        out[0]["say"] = f"Clamp something square on the table, to lay the block against, and put the indicator in the spindle so that {a}{word(p)} pushes it against that. The block is not there yet. Jog until the indicator is pushed in by {show.about(0.03)} or so."
        out.append({"say": "Now it comes to the place from the right side. Then turn the dial to 0.", "hold": "Hold: it goes there", "go": come(p, ROOM), "then": "It reads 0 now"})
        for i in range(o["times"]):
            out.append({"say": "It goes back, to make room for the block.", "hold": "Hold: it goes back", "go": [(a, -p * (n + ROOM), GO)]})
            out.append({"say": f"Lay the block against the stop, flat and clean: {show.size(n)} along {a}. The indicator will touch the block.", "hold": f"Hold: it goes to {show.size(n)}", "go": come(p, ROOM, -p * n), "ask": READ, "with": True})
            out.append({"say": "It goes back again.", "hold": "Hold: it goes back", "go": [(a, -p * (n + ROOM), GO)]})
            out.append({"say": "Take the block away. Is it out? The indicator goes on to the stop now.", "hold": "Hold: it goes to the stop", "go": [(a, -p * (n - 0.15), SLOW), *come(p, 0.4)], "ask": READ, "with": False})
    if kind == "scale" and o["how"] == "rule":
        ask = [{"key": "r", "label": "What does the rule show under the point?", "type": "len"}]
        out.append({"say": f"Clamp the rule along {a}, its numbers growing towards {a}{word(p)}, and put something with a sharp point in the spindle, just above it. Jog until the point stands over a line near the small end.", "zero": "It stands over a line"})
        for i in range(o["times"]):
            out.append({"say": f"Round {i + 1} of {o['times']}: to the beginning, always from the same side.", "hold": "Hold: it goes to the beginning", "go": come(p, 0.2), "ask": ask, "with": False})
            out.append({"say": f"Then {show.size(o['way'])} along the rule.", "hold": f"Hold: it goes {show.size(o['way'])}", "go": come(p, 0.2, p * o["way"]), "ask": ask, "with": True})
    if kind == "square":
        for turned in range(2 if o["turn"] == "yes" else 1):
            lie = "Turn the square over like the page of a book, left to right: its underside is on top now, the front edge stays in front. Clamp it again." if turned else "Clamp the square on the table, one edge along X in front, the other along Y at the left, and put the indicator in the spindle."
            for axis, n, edge, where in (("X", o["along"], "front", f"{lie} Let the indicator touch the front edge near its {'right' if turned else 'left'} end, so that Y+ pushes it in. Turn the dial to 0."),
                                         ("Y", o["deep"], "side", f"Now the {'right' if turned else 'left'} edge, near its front end, so that {'X−' if turned else 'X+'} pushes it in. Turn the dial to 0.")):
                sign = -1 if turned and axis == "X" else 1
                out.append({"say": where, "zero": "It reads 0 there"})
                to = {"X": "to the left" if sign < 0 else "to the right", "Y": "to the back"}[axis]
                for i in range(2):
                    out.append({"say": f"{show.size(n)} {to}, along the edge.", "hold": f"Hold: it goes {to}", "go": [(axis, sign * n, GO)], "ask": READ, "edge": edge, "turned": turned, "end": True})
                    out.append({"say": "And back.", "hold": "Hold: it goes back", "go": [(axis, 0.0, GO)], "ask": READ, "edge": edge, "turned": turned, "end": False})
    if kind == "tram":
        w = show.size(o["across"])
        for i in range(2):
            say = f"Put the indicator on an arm in the spindle so that it sweeps a circle {w} across, pointing down on the table or on a flat plate. Spindle out of gear, power to it off, quill and knee locked. At the front, turn the dial to 0. Then turn the spindle round by hand and read it at each place, without touching the arm." if i == 0 else "Turn the dial to 0 at the front and go round once more, the other way."
            out.append({"say": say, "ask": [{"key": q, "label": t, "type": "reading"} for q, t in (("right", "At the right"), ("back", "At the back"), ("left", "At the left"), ("front2", "At the front again"))], "sweep": i})
    if kind == "spindle":
        for gear, keys in ((("high", ("s1", "s2", "s3")), ("low", ("l1", "l2", "l3"))) if o["gears"] == "both" else (("", ("s1", "s2", "s3")),)):
            for i, q in enumerate(keys):
                say = f"Put the lever in the {gear.upper()} gear, with the spindle standing still. If LinuxCNC has to be told which gear it is, tell it. " if gear and i == 0 else ""
                out.append({"say": f"{say}{o[q]} rpm. Hold the button, wait until it turns evenly, and read the tachometer. It stops when you let go.", "hold": f"Hold: it turns at {o[q]} rpm", "go": "turn", "rpm": o[q], "gear": gear, "ask": [{"key": "rpm", "label": "Measured, rpm", "type": "rpm"}]})
    if kind == "ring":
        where = [f"{d:g}°" for d in sums.ANGLES]
        for band, more in (("upper", "just under the nicks in the top edge"), ("lower", "the wider band below")):
            out.append({"say": f"Leave the ring clamped. Measure across the {band} band, {more}, from nick to nick: {', '.join(where[:3])} and {where[3]}, counted from the right (X+) towards the back.", "band": band, "pic": "ring",
                        "ask": [{"key": f"d{i}", "label": f"{i + 1}: at {t}", "type": "len"} for i, t in enumerate(where)]})
    return out


def judge(kind: str, o: dict, plan: list[dict], got: list, facts: dict, show: Show, before: list | None = None, at: float | None = None) -> dict:
    """What check_sums makes of what was read; got: beside each step what was typed or touched there, or None"""
    a, p = o.get("axis", "X"), 1 if o.get("push", "+") == "+" else -1
    pairs = [(s, g) for s, g in zip(plan, got) if g]
    if kind == "again":
        r = got[0]["at"] if o["how"] == "probe" else [g["r"] for _, g in pairs]
        return sums.again(r, p, show, a, o["how"])
    if kind == "lost":
        if o["how"] == "probe":
            return sums.lost_probe(got[0]["at"], p, show, facts.get(a), a)
        plus, minus = ([g["r"] for s, g in pairs if s["side"] == q] for q in (1, -1))
        return sums.lost(list(zip(plus, minus)), p, show, facts.get(a), a, past=o["past"])
    if kind == "scale":
        if o["how"] == "probe":
            stop, block = ([g["at"] for s, g in pairs if s["go"] == q] for q in ("stop", "block"))
            # each block between the touches before and after it: what creeps meanwhile drops out
            return sums.scale_probe([((stop[i] + stop[i + 1]) / 2, b) for i, b in enumerate(block)], p, o["length"], show, a, before, at)
        far, near = ([g["r"] for s, g in pairs if s["with"] is q] for q in (True, False))
        if o["how"] == "rule":
            return sums.scale_rule(list(zip(near, far)), o["way"], show, a, before, at)
        start = [0.0, *near]
        return sums.scale([((start[i] + start[i + 1]) / 2, b) for i, b in enumerate(far)], p, o["length"], show, a, before, at)
    if kind == "square":
        places = []
        for turned in range(2 if o["turn"] == "yes" else 1):
            if o["how"] == "probe":
                front, side = got[2 * turned]["at"], got[2 * turned + 1]["at"]
                n = {"front": [(front[2 * i + 1] - front[2 * i]) / o["along"] for i in range(2)], "side": [(side[2 * i + 1] - side[2 * i]) / o["deep"] for i in range(2)]}
                places.append({**n, "fine": sums.FINE["probe"] / min(o["along"], o["deep"])})
                continue
            n = {"fine": sums.FINE["indicator"] / 2 / min(o["along"], o["deep"])}
            for edge in ("front", "side"):
                mine = [(s, g["r"]) for s, g in pairs if s.get("edge") == edge and s["turned"] == turned]
                end, back = [r for s, r in mine if s["end"]], [r for s, r in mine if not s["end"]]
                rise = [end[0] - back[0] / 2, end[1] - (back[0] + back[1]) / 2]
                # pushed in more: the edge has come nearer, against the way that pushes. Turned over, the front is gone along to the left
                push = 1 if edge == "front" else -1 if turned else 1
                along = (-o["along"] if turned else o["along"]) if edge == "front" else o["deep"]
                n[edge] = [-push * r / along for r in rise]
            places.append(n)
        return sums.square(places, show, o["how"], trusted=o["turn"] == "no")
    if kind == "tram":
        return sums.tram([{"front": 0.0, **g} for g in got if g], o["across"], show, o["cutter"])
    if kind == "spindle":
        return sums.spindle([{"gear": s["gear"], "asked": s["rpm"], "got": g["rpm"]} for s, g in pairs], facts.get("gears"))
    bands = {s["band"]: [g[f"d{i}"] for i in range(4)] for s, g in pairs}
    return sums.ring(bands["upper"], bands.get("lower"), o["dia"], show, o["dia"] + 2 * check_ring.WIDER, o["cutter"])


def value_said(kind: str, v: float, show: Show) -> str:
    """a result's one number, for the list of dates"""
    if kind == "spindle":
        return f"{abs(v) * 100:.0f} % off"
    if kind == "scale":
        return f"{show.slope(v)} too {'far' if v > 0 else 'short'}" if show.slope(v) != show.slope(0) else "right"
    if kind == "square":
        return f"{show.slope(v)} to the {'left' if v > 0 else 'right'}"
    return show.slope(v) if kind == "tram" else show.len(v)


# ---------------------------------------------------------------------- LinuxCNC
class Held(Rig):
    """touch_probe's Rig: moves that last only as long as the button is held"""

    def __init__(self, backend, stopped: threading.Event, held: Callable[[], bool]):
        super().__init__(backend, stopped)
        self.held = held

    def _watch(self, s) -> None:
        super()._watch(s)
        if not self.held():
            self.abort()
            raise Halt(LET_GO)

    def leave(self, target: dict, feed: float) -> list[float] | None:
        """Away from what it touches, until the probe lets go (G38.5): where that was"""
        return self.move(target, feed, guard=True, code="G38.5")

    def turn(self, rpm: int, say: Callable[[float | None], None]) -> None:
        """The spindle, until the button is let go"""
        fed = _feedback()
        try:
            self.cmd.mdi(f"S{rpm} M3")
            while True:
                time.sleep(0.02)
                s = self.look()
                if s.estop or s.task_state != self.l.STATE_ON:
                    raise Halt("The E-stop or the power went off")
                if self.stopped.is_set():
                    raise Halt("Stopped")
                if s.task_mode != self.l.MODE_MDI:
                    raise Halt("The machine was used from somewhere else")
                if not self.held():
                    return
                say(fed() if fed else None)
        finally:
            self.abort()
            self.cmd.spindle(self.l.SPINDLE_OFF)
            self.cmd.wait_complete(1)


def _feedback() -> Callable[[], float] | None:
    """What reads the spindle's true speed, where something in HAL writes it"""
    try:
        import hal
        if hal.pin_has_writer("spindle.0.speed-in"):
            return lambda: abs(float(hal.get_value("spindle.0.speed-in"))) * 60
    except Exception:
        pass
    return None


def cycle(name: str, rig, o: dict, tip: float, say: Callable[[str], None], show: Callable[[float], str], first: float | None) -> list | float:
    """The touches of one step with a probe. first: where the stop was touched, for a scale"""
    c, axis, p = Cycle(rig, tip, say, show), o.get("axis", "X"), 1 if o.get("push", "+") == "+" else -1
    i = "XYZ".index(axis)
    if name in ("again", "lost"):
        at, start = [], rig.pos()[i]
        c.touch(axis, p, 0.5)                        # (finds it; what counts comes from always the same way back)
        home = max(rig.pos()[i] - 0.05, start) if p > 0 else min(rig.pos()[i] + 0.05, start)
        for n in range(o["times"]):
            say(f"Touch {n + 1} of {o['times']}")
            c.go(**{axis: home})
            hit = c._to({axis: rig.pos()[i] + p * 0.25}, 2.0)
            if hit is None:
                raise Halt("It was not touched again. Is something loose?")
            if name == "lost":
                off = rig.leave({axis: hit[i] - p * 0.1}, 2.0)
                if off is None:
                    raise Halt("The probe did not let go within a tenth of an inch. Is it stuck, or is that much lost?")
                at.append((hit[i], off[i]))
            else:
                at.append(hit[i])
                c.step_back(axis, p, None)
        c.go(**{axis: home})
        return at
    if name in ("stop", "block"):
        if first is not None:
            c.go("It touched something on the way. Is the block out?" if name == "stop" else "It touched something on the way", **{axis: first - p * (0.15 + (o["length"] if name == "block" else 0))})
        at = c.touch(axis, p, 0.5, nothing=f"Nothing was touched where the {name} should be")
        c.go(**{axis: (first if first is not None else at) - p * (o["length"] + ROOM)})
        return at
    # along one side of a block: here, further on, here, further on
    axis, p, other, n = {"front": ("Y", 1, "X", o.get("along")), "left": ("X", 1, "Y", o.get("deep")), "right": ("X", -1, "Y", o.get("deep"))}[name]
    home, at = rig.pos(), []
    c.room(**{other: (home["XYZ".index(other)], home["XYZ".index(other)] + n)})
    for turn in range(4):
        c.go(**{other: home["XYZ".index(other)] + (n if turn % 2 else 0)})
        at.append(c.touch(axis, p, 0.5))
        c.go(**{axis: home["XYZ".index(axis)]})
    c.go(**{other: home["XYZ".index(other)]})
    return at


# ---------------------------------------------------------------------- in the console
class MachineCheck:
    """app: server.WebConsole. path(): the file of the results"""

    def __init__(self, app, path: Callable[[], Path]):
        self.app, self._path = app, path
        self.stopped = threading.Event()
        self.held_till = -math.inf
        self.busy = False
        self.text = ""                     # what it does now
        self.fed: float | None = None      # the spindle's speed, as LinuxCNC gets it
        self.n = 0                         # goes up with everything that a page has to read anew
        self.now: dict | None = None       # the check that is being done
        self.last: dict | None = None      # its result, until the next one begins
        self.made: dict = {}               # the ring that was made last: {dia, cutter}
        self.rig_of = Held                 # (the tests put a pretend one here)

    # ---- the results
    def _all(self) -> dict:
        try:
            got = json.loads(self._path().read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}
        return got if isinstance(got, dict) else {}

    def _ini(self):
        return self.app.backend.ini_path

    def _key(self) -> str:
        return str(Path(str(self._ini() or "none")).resolve())

    def results(self) -> list[dict]:
        """the newest first"""
        mine = self._all().get(self._key())
        rows = mine.get("results") if isinstance(mine, dict) else None
        return [r for r in rows if isinstance(r, dict) and r.get("kind") in BY_KIND and isinstance(r.get("value"), (int, float))][::-1] if isinstance(rows, list) else []

    def _write(self, rows: list[dict]) -> None:
        kept = self._all()
        kept[self._key()] = {"name": ini_value(self._ini(), "EMC", "MACHINE"), "results": rows[::-1][-KEPT:]}
        path = self._path()
        path.parent.mkdir(parents=True, exist_ok=True)
        new = path.with_name(f"{path.name}.new")
        new.write_text(json.dumps(kept), encoding="utf-8")
        new.replace(path)

    # ---- what the page sees
    def state(self) -> dict:
        """in the stream of states: only what changes quickly"""
        return {"busy": self.busy, "text": self.text, "n": self.n, "fed": None if self.fed is None else round(self.fed)}

    def shown(self, mm: bool = False) -> dict:
        st, show = self.app.backend.poll(), Show(mm)
        real = self.app._is_real(st)
        probe = self.app.probe.settings()["tool"] if real else 0
        run = None
        if self.now:
            q = self.now
            s = q["steps"][q["i"]]
            run = {"kind": q["kind"], "opts": q["opts"], "i": q["i"], "of": len(q["steps"]), "moved": q["moved"], "bad": q["bad"],
                   **{k: s.get(k, "") for k in ("say", "note", "zero", "hold", "then", "pic")}, "ask": s.get("ask", []), "jog": bool(s.get("zero")) or isinstance(s.get("go"), str) and s["go"] in ("again", "lost", "stop", "front", "left", "right")}
        spin = self.app.spindle() or {}
        top, low = self.app._max_rpm() or 0, spin.get("low") or 0
        sizes = {"s1": top * 0.2, "s2": top * 0.5, "s3": top * 0.85, "l1": low * 0.25, "l2": low * 0.5, "l3": low * 0.85} if top else {}
        start = {"spindle": {**{k: int(v // 10 * 10) for k, v in sizes.items() if v >= 20}, **({"gears": "both"} if low else {})}, "ring": self.made}
        rows = [{**r, "said": value_said(r["kind"], r["value"], show)} for r in (self.results() if real else [])]
        return {"can": real, "why_not": "" if real else NO_MACHINE, "machine": ini_value(self._ini(), "EMC", "MACHINE") if real else "", "file": Path(str(self._ini() or "")).name if real else "", "checks": CHECKS, "hows": HOWS, "start": start, "probe": probe,
                "run": run, "last": self.last, "results": rows, "n": self.n}

    # ---- the buttons
    def stop(self) -> None:
        """Any stop of the console. At once, from any thread."""
        self.stopped.set()

    def held(self) -> bool:
        return time.monotonic() < self.held_till

    def action(self, req: dict) -> dict:
        act = req.get("do")
        if act == "hold":                    # (not through the console's lock: it must not come late)
            if self.busy and self.held():    # once let go, or late, it is over: only a new press begins again
                self.held_till = time.monotonic() + HOLD_S
            return {"ok": self.busy}
        if act == "let":
            self.held_till = -math.inf
            return {"ok": True}
        with self.app._lock:
            ok, text = self._act(act, req)
            self.n += 1
            return {"ok": bool(ok), "message": text}

    def _act(self, act, req: dict) -> tuple[bool, str]:
        st = self.app.backend.poll()
        if not self.app._is_real(st):
            return False, NO_MACHINE
        if self.busy:
            return False, "It moves just now"
        if act == "begin":
            return self._begin(st, req)
        if act == "forget":
            rows = self.results()
            left = [r for r in rows if r.get("id") != req.get("id")]
            if len(left) == len(rows):
                return False, "That result is not there any more"
            self._write(left)
            return True, "Taken out of the list"
        if act == "ring":
            return self._ring(req)
        if act == "end":
            self.now = None
            return True, "Given up. Nothing was kept"
        q = self.now
        if not q:
            return False, "No check is going on"
        step = q["steps"][q["i"]]
        if act == "zero" and step.get("zero"):
            why = self.app._motion_safety_reason(st, "check the machine")
            if why:
                return False, why
            q["zero"] = self._place(st)
            return self._next(None)
        if act == "back":
            if q["i"] == 0:
                return False, "This is the first step"
            q["i"] -= 1
            q["got"][q["i"]], q["moved"], q["bad"] = None, False, ""
            return True, ""
        if act == "go" and step.get("go"):
            return self._go(st, step)
        if act == "type":
            if step.get("zero") or (step.get("go") and not q["moved"]):
                return False, "First the step above"
            return self._typed(step, req.get("values"))
        return False, "What is to be done?"

    def _place(self, st) -> list[float]:
        k = 25.4 if getattr(self.app.backend, "ini_is_metric", False) else 1.0
        return [float(v) / k for v in st.pos_mach[:3]]

    def _begin(self, st, req: dict) -> tuple[bool, str]:
        o, why = checked(req.get("kind"), {**(req.get("opts") if isinstance(req.get("opts"), dict) else {}), "mm": req.get("mm") is True})
        if o is None:
            return False, why
        if o["how"] == "probe" and not self.app.probe.settings()["tool"]:
            return False, "No touch probe is set up yet: that is done in the zero step of Get ready"
        plan = steps(req["kind"], o, Show(req.get("mm") is True))
        self.last = None
        self.now = {"kind": req["kind"], "opts": o, "mm": req.get("mm") is True, "steps": plan, "got": [None] * len(plan), "i": 0, "zero": None, "moved": False, "bad": "", "first": None}
        return True, ""

    def _typed(self, step: dict, values) -> tuple[bool, str]:
        out, most = {}, {"reading": 1.0, "len": 100.0, "rpm": 100000.0}
        for f in step.get("ask", []):
            v = values.get(f["key"]) if isinstance(values, dict) else None
            if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or abs(v) > most[f["type"]] or (v < 0 and f["type"] != "reading"):
                return False, f"{f['label']} A number is missing" if f["label"].endswith("?") else f"{f['label']}: a number is missing"
            out[f["key"]] = float(v)
        if step.get("band") and any(abs(v - self.now["opts"]["dia"]) > 0.15 * self.now["opts"]["dia"] for v in out.values()):
            return False, f"One of these is far from {Show(self.now['mm']).size(self.now['opts']['dia'])}. Is it typed right?"
        return self._next(out or None)

    def _next(self, got) -> tuple[bool, str]:
        q = self.now
        q["got"][q["i"]] = got
        q["moved"], q["bad"] = False, ""
        if q["i"] + 1 < len(q["steps"]):
            q["i"] += 1
            return True, ""
        return self._finish()

    def _finish(self) -> tuple[bool, str]:
        q, ini, show = self.now, self._ini(), Show(self.now["mm"])
        metric = bool(getattr(self.app.backend, "ini_is_metric", False))
        o, axis, kind = q["opts"], q["opts"].get("axis", ""), q["kind"]
        rows, i = self.results(), "XYZ".find(axis) if axis else -1
        same = [r for r in rows if r["kind"] == kind and r.get("axis", "") == axis]
        at = q["zero"][i] if q["zero"] and i >= 0 else None
        if at is not None and kind == "scale":          # the middle of the way it was measured over
            p = 1 if o["push"] == "+" else -1
            at += p * o["way"] / 2 if o["how"] == "rule" else -p * o["length"] / 2
        has = {j: v for j in (joints_of(ini, axis) if axis else []) if (v := {n: t for n, t in section(ini, f"JOINT_{j}").items() if n.endswith("SCALE") or n == "BACKLASH"})}
        recent = [r for r in same if time.time() - r.get("id", 0) / 1000 < 60 * 86400 and r.get("with") == json.loads(json.dumps(has))]       # (with another SCALE it was another machine)
        found = judge(kind, o, q["steps"], q["got"], machine_facts(ini, metric), show, recent, at)
        found["change"] = lines_to_change(ini, axis, found["change"], metric)
        if same and found["good"] != "unsure":
            was = same[0]
            text = f"On {was['when']} it was {value_said(kind, was['value'], show)}."
            if kind not in ("scale", "square", "spindle") and found["value"] > was["value"] + max(0.0005 if kind != "tram" else 1e-4, 0.5 * abs(was["value"])):
                text += " It has grown since."
            found["more"].append(text)
        self.last = {**found, "id": int(time.time() * 1000), "when": time.strftime("%Y-%m-%d"), "kind": kind, "axis": axis, "how": o["how"], "opts": o, "with": json.loads(json.dumps(has)), "read": [g for g in q["got"] if g]}
        self.now = None
        self._write([self.last, *rows])
        with self.app.core._lock:
            self.app.core._log(f"Machine check: {BY_KIND[kind]['name']} {axis}: {found['text']}")
            self.app.core._bump()
        return True, "Kept with its date"

    # ---- the moves
    def _go(self, st, step: dict) -> tuple[bool, str]:
        app, be, q = self.app, self.app.backend, self.now
        o, turns, probes = q["opts"], step["go"] == "turn", isinstance(step["go"], str) and step["go"] != "turn"
        self.stopped.clear()                 # (a stop from here on counts)
        why = app._motion_safety_reason(st, "check the machine") or app.probe._spins(st)
        if why:
            return False, why
        if turns:
            why = app.probe.hinders(st, spindle=True) or ("Set the spindle's slider under Machine to 100 % first" if int(st.spindle_override) != 100 else "")
            if why:
                return False, why
        tool = app.probe.settings()
        if probes:
            if not tool["tool"] or int(st.tool_in_spindle or 0) != tool["tool"]:
                return False, "The probe is not in the spindle"
            if not Rig.connected() and self.rig_of is Held:
                return False, "No probe is connected: nothing in HAL drives motion.probe-input"
            if getattr(st, "probe_on", False):
                return False, "The probe already says it touches something"
            if not app.probe.seen:
                return False, "Touch the tip with a finger first: the light here must go on and off"
        rig = self.rig_of(be, self.stopped, self.held)
        why = "" if turns else rig.why_not()
        way = []
        if not why and isinstance(step["go"], list):
            here, zero = rig.pos(), q["zero"]
            if zero is None:
                return False, "Set the place first: go back to that step"
            way = [(a, zero["XYZ".index(a)] + d, f) for a, d, f in step["go"]]
            moved = next((a for i, a in enumerate("XYZ") if a not in {w[0] for w in way} and abs(here[i] - zero[i]) > BESIDE), "")
            limits = rig.limits()
            over = next((a for a, to, _ in way if not limits[a][0] + 0.01 <= to <= limits[a][1] - 0.01), "")
            if moved:
                why = f"{moved} was moved since the place was set: jog it back, or go back to that step"
            elif over:
                why = f"{over} would go past the end of its travel. Set all of it up further in"
        if why:
            return False, why
        ensure = getattr(be, "_ensure_mode", None)
        if ensure and not ensure(rig.l.MODE_MDI):
            return False, "The machine does not take the move"
        self.held_till = time.monotonic() + HOLD_S + 0.2         # (the first word of the button comes after the answer to this)
        self.busy, self.text, self.fed, be.probing = True, "Starting", None, True
        args = (rig, step, way, o, tool["tip"], tuple(st.active_gcodes or ()), rig.feed(), Show(q["mm"]).size)
        threading.Thread(target=self._work, args=args, name="dp-web-check", daemon=True).start()
        return True, ""

    def _say(self, text: str) -> None:
        self.text = text

    def _turned(self, rpm: float | None) -> None:
        self.fed, self.text = rpm, "The spindle turns" if rpm is None else f"LinuxCNC reads {rpm:.0f} rpm"

    def _work(self, rig, step: dict, way: list, o: dict, tip: float, modes: tuple, feed: float, show) -> None:
        got, why, q = None, "", self.now
        try:
            if step["go"] == "turn":
                rig.turn(step["rpm"], self._turned)
            elif way:
                self.text = f"{way[-1][0]} moves"
                for axis, to, f in way:
                    if abs(rig.pos()["XYZ".index(axis)] - to) > 1e-6:
                        rig.move({axis: to}, f, guard=False)
            else:
                got = {"at": cycle(step["go"], rig, o, tip, self._say, show, q["first"])}
        except Halt as e:
            why = str(e)
        except Exception as e:                   # the machine is left where it is
            print(f"[convomill-web] check: {type(e).__name__}: {e}", file=sys.stderr)
            why = f"It failed ({type(e).__name__})"
        try:
            if why:
                rig.abort()
            rig.restore(modes, feed)
        except Exception as e:
            print(f"[convomill-web] check: {type(e).__name__}: {e}", file=sys.stderr)
        with self.app._lock:
            self.app.backend.probing = self.busy = False
            self.held_till, self.text = -math.inf, ""
            if self.stopped.is_set() and not why:
                why = "Stopped"
            q["bad"] = f"{why}{'' if why.endswith('?') else '.'} Hold the button to do this step again." if why else ""
            if not why:
                q["moved"] = True
                if got is not None:
                    if step["go"] == "stop" and q["first"] is None:
                        q["first"] = got["at"]
                    self._next(got)
                elif not step.get("ask") and not step.get("then"):
                    self._next(None)             # nothing to read here
            self.n += 1

    # ---- the test ring
    def _ring(self, req: dict) -> tuple[bool, str]:
        o, why = checked("ring", {**(req.get("opts") if isinstance(req.get("opts"), dict) else {}), "mm": req.get("mm") is True}, "make")
        if o is None:
            return False, why
        table, app = self.app.tools_dict(), self.app
        row = next((t for t in table["tools"] if t["tool"] == o["tool"]), None)
        if row is None:
            return False, f"T{o['tool']} is not in the tool table"
        cutter = float(row["diameter"]) / (25.4 if table["units"] == "mm" else 1)
        if (row.get("profile") or {}).get("shape") not in (None, "flat", "bull"):
            return False, f"T{o['tool']} is no flat end mill"
        why = check_ring.why_not(o["dia"], o["block"], o["high"], cutter)
        if why:
            return False, why
        mm = req.get("mm") is True
        text = check_ring.program(o["tool"], cutter, o["dia"], o["block"], o["high"], o["stuff"], float(app._max_rpm() or 2500), mm)
        r = app.catalog_action({"action": "add", "name": check_ring.NAME, "text": text})
        if r["ok"]:
            name = r["name"]
            half, k = o["block"] / 2, 25.4 if mm else 1
            r = app.catalog_action({"action": "load", "name": name, "ask_unsaved": req.get("sure") is not True})
            self.made = {"dia": o["dia"], "cutter": round(cutter, 4)}
            if r["ok"]:
                app.set_workpiece({"min": [-half * k, -half * k, -(2 * o["high"] + 0.1) * k], "max": [half * k, half * k, 0], "units": "mm" if mm else "inch"})
                return True, f"{name} is loaded. Look at it, then get ready to cut"
            if r.get("unsaved"):
                return False, f"{name} is in the list of programs. The program that is loaded has changes that are not saved: open the ring from the list when you are done with it"
        return False, r["message"]
