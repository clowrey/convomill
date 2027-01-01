#!/usr/bin/env python3
"""ConvoMill web console (trial): a small local web service in front of LinuxCNC.

The page (page/) shows the run screen: machine-state banner, program listing with the running
event, toolpath preview (simulator/viewer.js), readout and run keys. This service keeps the same
ConvoMill logic as the GTK console (ConsoleCore over lcnc_backend) and talks to the page with:

  GET  /                    the page
  GET  /api/events          Server-Sent Events: machine state as JSON, about 10 times a second
  GET  /api/program         loaded program: ConvoMill events, G-code, toolpath segments
  POST /api/cmd             {"cmd": "...", "value": ...} -> {"ok": bool, "message": str}
  GET  /api/editor          ConvoMill program as blocks, event specs, validation, undo depth
  POST /api/edit            {"action": update|insert|delete|move|renumber|undo|rename|new|save|preview, ...}
                            plain G-code: {"action": check_gcode|set_gcode, "title", "text", "base": what it was typed over, "mends": true: it may still stop at another fault that was there before}
                            PROG 2 (the text editor): {"action": check_text|set_text, "text": ..., "base": what it was typed over, "over": as in /api/editor}
  GET  /api/catalog         program files: name, kind, size, date, title, event/line count
  GET  /api/catalog/preview?name=  a file's listing and toolpath, translated without loading it; &cuts=1: and what its cuts are, for its price (page/money/next_price.js)
  GET  /api/catalog/small?name=&v=  the small picture of its finished part (small_pictures.py); without v: whether there is one, and which is wanted
  POST /api/catalog         {"action": load|edit|delete, "name": ...} | {"action": "small", "name", "v", "data"}: that picture, as the page drew it
  GET  /api/runs?program=   what was cut, the newest first (run_log.py): {sim, now: the loaded program {program, mark}, runs}; without program: all
  POST /api/runs            {"action": "said", "id": of the run, "tool", "as": program|always|no}: the answer about a tool's feed, so that it is asked once
  GET  /api/shop            what only the shop can say (shop_facts.py): {price: its numbers for what work costs, wear: how long each tool has cut, null without a log of runs, shelf, first: where there is something,
                            costs: what the tools cost, how long they last, and what was taken out (tool_costs.py)}
  GET  /api/check?mm=1      "Check the machine" (check_machine.py): the checks, the step of the one that is going on, the results by date; POST: {"do": begin|zero|go|hold|let|type|back|end|forget|ring}
  POST /api/shop            {"action": "price", sign|hour|setup|next|percent|per|parts...: what is named changes} | {"action": "new", "tool"}: a new cutter is in it |
                            {"action": "good", "tool", "minutes"}: how long one is good for, null: nothing is said
                            {"action": "shelf", ...}: bars, plates and offcuts, and which one a program is cut from | {"action": "first", "done", "have"}: the first set-up (shop_shelf.py)
                            {"action": "costs", "tools": {"7": {new, insert, drawer...}}, "life": {"7 steel rough": minutes}, "by": "cost"} | {"action": "drop", "id"}: of a cutter that was taken out;
                            "new" takes why: worn|chipped|broken as well, and what was lost (ToolCosts.swap())
  GET  /api/jobs            today's jobs, in their order (jobs.py); /api/jobs/program?name= what a page needs of a program for them; POST {"action": add|many|done|drop|clear|first|by|move|...}
  GET  /api/history?name=   the earlier states of a program, and what is set up for it and not made yet; /api/history/state?name=&id= what one is made of; POST {"action": back|keep|let|copy|together|waiting|facts} (part_history.py)
  GET  /api/papers          quotes and invoices (papers.py): {head, papers, customers, numbers}; ?id= all of one, ?program= what the price of one needs; POST {"action": head|new|save|finish|copy|drop|state|choose|order|invoice|paid|...}
  GET  /api/blocks          somebody's own building blocks for parts built by hand (own_blocks.py); POST {"action": keep|drop|back|start}
  GET  /api/photos?program=&id=  photos of the clamped part (photos.py); POST {"action": add|drop|sheet, "program", ...}
  GET  /api/run/address     where a phone finds the big view, /run (phone_address.py)
  GET  /api/mdi             MDI history, active modals, spindle/WCS state, safety readiness
  POST /api/mdi             {"action": preview|run|clear, "cmd": ...}
  GET  /api/jog             jog state, limits, steps/rates, spindle/coolant selectors, safety readiness
  POST /api/jog             {"action": step|cont_start|cont_hold|cont_stop|zero_axis|spindle|coolant|home|go_home, ...}
                            (a continuous jog stops unless cont_hold arrives every < JOG_HOLD_S;
                            go_home rapids to machine zero, Z first; cont_stop with no axis aborts it)
  GET  /api/setup           test mode, units, program inhibit, M01/blkdel, 9 work offsets (G54..G59.3)
  POST /api/setup           {"action": test_mode|prog_inhibit|units|optional_stop|block_delete|select_wcs|zero_axis|set_offset|code|
                            keep_zero|use_zero|touch_edge|probe|inspect|setter|tool_zero|tool_measure|tool_trust|tool_holders|tool_stop|tool_from|tool_forget|turn_stop|turn_from|turn_zero|air, ...}
                            (air: "do": plan|back; a run in the air is started by cycle_start of /api/cmd with "air": inches higher: air_run.py)
  GET  /api/status          machine, motion, axis limits, CAN bridge, PLC log, faults
  POST /api/status          {"action": clear_errors|clear_log}
  GET  /api/ai              AI assistant state, sessions, turns, live stream, recordings
                            ?live=1: only what it hears, thinks and makes at this moment (ai_now())
  POST /api/ai              {"action": send|cancel|mode|dictate_start|dictate_stop|ptt_start|ptt_stop|replay|new_session|switch_session|compact|undo, ...}
                            and, after the login only, keys and cost: key|key_try {"which": claude|gemini}, key_model, key_limit (ai_keys.py, ai_costs.py)
  GET  /api/tools           tool table rows, path, units, spindle tool, loaded-program tools; levels, places, library: what is at hand (tool_levels.py)
  GET  /api/tools/library?rev=   the tools without a number, for a page that keeps them by their rev
  POST /api/tools           {"action": update|add|delete|load, ...} | {"action": "level", tools, level: here|reserve|rest} | {"action": "places", count, in} |
                            {"action": "fetch", reserve, rest: minutes} | {"action": "clamp", again, loose: minutes} | {"action": "library", add: [{diameter, comment}] or drop: [ids] or "all" or
                            back: what GET .../library said, where there is none}
  POST /api/workpiece       {"min": [x,y,z], "max": [x,y,z], "material"} or {"clear": true}, optional "name" (a catalog
                            file; else the loaded program): its stock block
  GET  /api/classic         the screen of the original control's mode the core is in (classic.py)
  POST /api/classic         {"key": "MODE SELECT" | "SOFT 1" | "X" | ...}: press a key of it
  GET  /api/part            the loaded program's finished part: build123d script, setup, program units, STEP, DXF or SVG file
  GET  /api/part/step       that STEP file; /api/part/dxf, /api/part/svg: the flat drawing
  GET, POST /api/login      who may only look and who may run the machine (login.py): every request passes it first
  GET  /api/part/sides      the programs for its other sides, and whether they are still for this part
  POST /api/part            {"title", "drawing"}: what was changed on the part's drawing (part_drawing.py) |
                            {"title", "script", "setup", "cam", "step", "dxf", "svg"}: save it in the program's .cad.json (the page runs
                            it); with "make": {"name", "kind": ngc|dp, "text", "units", "stock", "overwrite"}, put
                            the program the page wrote from the part in the catalog and load it; "make": {"take": [{lib, tool}]}: tools of the library that it
                            uses get these numbers in the same step (or "retake": true comes back: one of them is another tool's by now)

Standard library only (no web framework), bound to 127.0.0.1 unless --host says otherwise. The
page is not part of the safety chain: E-stop and the keypad are hardware / CAN.

Usage (inside LinuxCNC's environment, see run-web.sh):
  server.py --demo                     mock machine, no LinuxCNC
  server.py --attach -ini <path.ini>   attach to a running LinuxCNC
  server.py --set-password             the password that runs the machine; a real one does nothing before it is set (login.py)
"""
from __future__ import annotations

from bisect import bisect_left, bisect_right
from functools import lru_cache
import hashlib
import importlib.util
import ipaddress
import argparse
import base64
import copy
import json
import os
import math
import re
import shutil
import socket
import tempfile
import urllib.parse
import weakref
import zlib
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parent))
import folders  # noqa: E402
import app_version  # noqa: E402

folders.import_all()
HERE = folders.REPO

REPO = folders.REPO

from button_hints import action_block_reason, next_required_actions, unhomed_axes  # noqa: E402
from ai_bridge import read_axis_limits  # noqa: E402
from console_core import (  # noqa: E402
    AUTH_EVENT_BY_ID,
    AUTHENTIC_EVENTS,
    ConsoleCore,
    ProgBlock,
    _parse_single_dp_line,
    build_dp_program,
    dp_canon,
    format_block_seq,
    next_inserted_seq,
    program_mark,
    validate_dp_program,
)
from dp_to_gcode import ext_cycles  # noqa: E402
from lcnc_backend import (  # noqa: E402
    MachineState,
    _looks_like_dp,
    make_backend,
    normalize_mdi_dp_block,
    parse_gcode_segments,
    preview_dp_text,
    translate_mdi_dp_block,
)
from gcode_preview import _eval_ngc_arg  # noqa: E402
from sim_timing import DEFAULT_MAX_IPS, FALLBACK_FEED_IPM, PLACE_ONLY, line_feeds, max_linear_ips, segment_feed_ipm  # noqa: E402
import part_drawing
import part_pack
from ini_file import homes_by_switch, missing_subs, unfit  # noqa: E402
import settings  # noqa: E402
import tool_levels  # noqa: E402
import tool_table_io  # noqa: E402
from tool_profile import _finite_nonneg, parse_tool_profile, tool_use  # noqa: E402
from air_run import AirRun  # noqa: E402
from before_run import Before, rpm_limit  # noqa: E402
import late_order  # noqa: E402
from in_travel import outside  # noqa: E402
import classic  # noqa: E402
from alerts import Alerts, stops_of  # noqa: E402
import connections  # noqa: E402
import gcode_text  # noqa: E402
import login  # noqa: E402
from hardware import Hardware  # noqa: E402
import page_files  # noqa: E402
import long_work  # noqa: E402
from long_work import many_objects  # noqa: E402
from jobs import Jobs  # noqa: E402
from part_states import PartStates  # noqa: E402
from own_blocks import OwnBlocks  # noqa: E402
from papers import Papers  # noqa: E402
from photos import FILE as PHOTOS, Photos  # noqa: E402
import own_programs  # noqa: E402
import program_list  # noqa: E402
from small_pictures import FILE as SMALL, SmallPictures, mark_of as small_mark  # noqa: E402
import phone_address  # noqa: E402
from live_progress import LiveProgress  # noqa: E402
from run_log import Look, RunLog, is_simulator  # noqa: E402
from shop_facts import ShopFacts  # noqa: E402
from shop_shelf import ShopShelf  # noqa: E402
from tool_costs import ToolCosts  # noqa: E402
from tool_lengths import ToolLengths, rest_of, stops as program_stops  # noqa: E402
from part_probe import PartProbe  # noqa: E402
from tool_setter import ToolSetter  # noqa: E402
from turned_zero import Turns  # noqa: E402
from touch_probe import TouchProbe  # noqa: E402
from check_machine import MachineCheck  # noqa: E402

TICK_S = 0.02          # core / dry-run tick (50 Hz)
DEFAULT_PROGRAM = "bearing_seal_housing.dp"   # the catalog program the console opens with (all of its part is cut; seal_housing_not_complete.dp is the one that is not)
FOREIGN_EXT = (".txt", ".cnc", ".gcode", ".gc", ".g", ".eia", ".iso", ".mpf", ".min", ".prg", ".ncc", ".fnc", ".h")     # G-code of other controls and CAM programs, kept as .ngc (add-ons/programs-from-elsewhere reads it)
PROGRAM_MOST = 16_000_000     # letters of a program: one this long loads in some seconds (LETTERS in planner/several-parts/part_copies.js stays under it)
STREAM_S = 1 / 30      # state push to the page (30 Hz; the page glides the tool between pushes)
# Continuous jog watchdog: while a jog button is held the page sends cont_hold every ~100 ms; if
# none arrives for this long (network drop, frozen or closed tab) the service stops the axis.
# The mill has no limit switches, so a lost "button released" must never leave an axis moving.
JOG_HOLD_S = 0.4
WATCHDOG_S = 0.05      # how often the jog-watchdog thread looks (backends with a stop channel)
# commands whose stop is sent on the stop channel before the console lock is taken
FAST_STOPS = {"estop": "estop", "motion_stop": "pause", "reset": "abort"}
# What a real machine answers to MDI, jog, GO HOME, HOME, tool LOAD (M6), spindle start and
# manual coolant while the banner reads SIMULATE. The pages show a SIMULATE badge for it.
SIMULATE_BLOCK_MSG = "SIMULATE is on — press LIVE to move the machine"
# Jogging while not referenced, on a real machine only. The mill has no home or limit switches and
# no encoder batteries: the operator jogs each axis to its reference mark and then presses HOME,
# which sets machine zero where the axis stands. Until then LinuxCNC has no travel limits, so the
# jog is slow and the steps are short. The hold watchdog (JOG_HOLD_S) applies as for any jog.
# LinuxCNC error messages (following error, drive fault, soft limit, interpreter) are kept with
# their time in a history that RESET does not erase, and on a real machine appended to this file.
FAULT_LOG = Path.home() / "convomill-faults.log"
LENGTHS_FILE = settings.folder("web") / "tool_lengths.json"     # which tools' lengths are known (tool_lengths.py)
TOOLS_OUT_FILE = settings.folder("web") / "tools_out.json"      # the tools of the table that this shop has not got
RUNS_FILE = ".runs.jsonl"      # in the programs' folder: what was cut (run_log.py); DP_WEB_RUNS: another file, "" for none
ZEROS_FILE = settings.folder("web") / "zeros.json"      # the default zero and each part's last one
FAULT_KEEP = 200
# cia402_csp.comp reports a drive fault with this text on the LinuxCNC error channel
DRIVE_FAULT_TEXT = "cia402_csp: drive fault, CiA 402 error code 0x"
UNREF_JOG_IPS = 0.20       # in/s (12 in/min), the most a jog may ask for while not referenced
UNREF_STEP_IN = 0.1        # in, the longest single step while not referenced
UNREF_NOTE = "NOT REFERENCED — no travel limits. Jog slowly to the reference marks, then press HOME"

# GO HOME on the JOG page: rapid to machine zero (the HOME reference), Z first so the tool lifts
# clear of the part before X and Y travel. Both lines are queued as MDI; STOP JOG aborts them.
GO_HOME_MDI = ("G53 G0 Z0", "G53 G0 X0 Y0")
GO_HOME_GRACE_S = 0.5   # ticks before LinuxCNC reports the queued MDI as running
OLD_S = 1.5                # no whole pass of the tick loop for so long (held up, or failing): the last state is no longer that of now
JUST_NOW_S = 0.3           # it moves at this moment
STILL_S = 2.0              # an axis counts as moving this long after it did: between two steps of a jog, or two moves of homing


# The 17 ConvoMill events for the editor: code, name, words (letter, description, default) and the
# words the control requires before the event is complete.
# What a blank word really does, as the translator (translator/dp_to_gcode/emit.py) handles it:
# {event: {letter: (short hint shown greyed in the empty field, explanation on hover)}}.
# Numbers are checked by test_server.py (blank and the number translate identically); words
# describe a value carried over from earlier in the program. Required words have no hint.
_CUR = ("current", "Blank: this axis stays where it is")
_FEED = ("keep", "Blank: the feed from before")
_KEEP = lambda what: ("keep", f"Blank: {what} from before")  # noqa: E731
_MILL = {
    "O": ("= W", "Blank: same as the 1st reference plane W"),
    "C": ("0", "Blank: C0, tool centre on the line"),
    "G": ("0", "Blank: G0, outline (G7 = pocket)"),
    "D": ("0", "Blank: D0, clockwise (as the real control, with M3 or M4)"),
    "J": ("0.6 Ø", "Blank: pocket stepover 0.6 x the tool diameter"),
    "K": ("0", "Blank: full depth in one pass"),
    "P": ("= F", "Blank: plunges at the milling feed F"),
    "V": ("= F", "Blank: finish pass at the milling feed F"),
    "L": ("0", "Blank: no finish allowance"),
    "F": _FEED,
}
BLANK_HINTS: dict[str, dict[str, tuple[str, str]]] = {
    "0": {"X": _CUR, "Y": _CUR, "Z": _CUR, "F": _FEED,
          "G": ("keep", "Blank: the active hole cycle stays (G0 cancels it)"),
          "W": _KEEP("the cycle's 1st reference plane"), "O": _KEEP("the cycle's 2nd reference plane"),
          "K": ("keep", "Blank: the cycle's peck from before (0 when the cycle changes)"),
          "L": ("keep", "Blank: the cycle's dwell from before (0 when the cycle changes)"),
          "Q": _KEEP("the cycle's peck clearance")},
    "1": {"X": _CUR, "Y": _CUR, "Z": _CUR, "F": _FEED,
          "P": ("keep", "Blank: the plane from before (XY at the start)"),
          "C": ("keep", "Blank: cutter compensation stays as it is")},
    "2": {"F": _FEED, "D": _KEEP("the direction of the previous arc"),
          "P": ("keep", "Blank: the plane from before (XY at the start)"),
          "C": ("keep", "Blank: cutter compensation stays as it is")},
    "3": dict(_MILL),
    "4": {**_MILL, "A": ("unused", "The overlap angle is not used by the translator")},
    "5": {"X": ("last", "Blank: the previous Bolt Circle's centre, else the current position"),
          "Y": ("last", "Blank: the previous Bolt Circle's centre, else the current position"),
          "A": ("0", "Blank: first hole at 0 degrees (+X)"), "F": _FEED,
          "G": _KEEP("the hole cycle"), "Z": _KEEP("the cycle's hole bottom"),
          "W": _KEEP("the cycle's 1st reference plane"), "O": _KEEP("the cycle's 2nd reference plane"),
          "K": _KEEP("the cycle's peck"), "L": _KEEP("the cycle's dwell"), "Q": _KEEP("the cycle's peck clearance")},
    "6": {"X": ("0", "Blank: no X step"), "Y": ("0", "Blank: no Y step"), "Z": ("0", "Blank: no Z step")},
    "S": {k: ("keep", "Blank: keeps its previous setting") for k in "PABIJXZ"},
    "R": {"C": ("0", "Blank: rotation off"),
          "X": _KEEP("the previous Rotate's centre"), "Y": _KEEP("the previous Rotate's centre")},
}
# words the translator needs but the core's list does not mark (it stops with "... is missing")
# (frame R: the real control stops with fault 036 without it; the translator warns and uses R0)
_REQUIRED_EXTRA = {"3": ["W", "R"], "4": ["X", "Y", "W"]}

# Concise event descriptions and required-word text strictly from translator/dp_to_gcode/events.py & emit.py.
EVENT_TOOLTIPS: dict[str, tuple[str, str]] = {
    "0": ("Rapid to X Y Z; with a hole cycle active, a hole there (G1 drill, G2 counterbore, "
          "G3 peck, G4/G8 tap, G5/G7 bore; G6 loads the position).", "none"),
    "1": ("Straight feed move (G1) with optional cutter compensation C1/C2.", "none (modal F if none active)"),
    "2": ("Circular or helical arc mill (D0 CW, D1 CCW) in XY/YZ/ZX.", "X/Y or A/B, I/J or R"),
    "3": ("Rectangular frame (G0) or pocket (G7) milled from the lower-left corner.", "X, Y, Z, W, R"),
    "4": ("Circular contour (G0) or concentric pocket (G7) about center X Y.", "X, Y, R, Z, W"),
    "5": ("Equally spaced holes on a circle about centre X Y (H can run only some of them).","R, H, Z (and G if none active)"),
    "6": ("Repeats preceding blocks starting at N=F for T additional passes.", "none (T=passes; F/X/Y/Z optional)"),
    "7": ("Calls blocks F through L inline as a subroutine.", "none (F first block, L last block)"),
    "8": ("Pause (G4) for L seconds.", "none"),
    "9": ("Machine M codes, spindle S, tool T (H/D), and work offset E.", "none"),
    "C": ("Swept concave (G8) or convex (G9) cavity trough along local Y.", "L, R (or I and J)"),
    "E": ("ISO EIA G-code line passed through to LinuxCNC.", "none"),
    "G": ("Graphics event of the original control: ignored on LinuxCNC (kept as a comment).", "none"),
    "R": ("Rotates following XY geometry by C degrees CCW about X Y.", "none"),
    "S": ("Sets units P0/P1, part offsets A/B, mirror I/J, and scale X/Z.", "none"),
    "T": ("Program comment or operator message.", "none"),
    "X": ("LinuxCNC extended cycle fallback; pick G1..G19 from LINUXCNC CYCLES.", "G (1..19), Z"),
}

EVENT_SPECS = [
    {
        "id": e.event_id,
        "label": e.menu_label.split("-", 1)[-1],
        "title": e.screen_title,
        "summary": EVENT_TOOLTIPS.get(e.event_id, (e.screen_title, "none"))[0],
        "req_text": EVENT_TOOLTIPS.get(e.event_id, (e.screen_title, "none"))[1],
        "tooltip": (
            f"{EVENT_TOOLTIPS[e.event_id][0]}\nRequired: {EVENT_TOOLTIPS[e.event_id][1]}"
            if e.event_id in EVENT_TOOLTIPS
            else e.screen_title
        ),
        "fields": [{"letter": f.letter, "desc": f.desc,
                    "hint": BLANK_HINTS.get(e.event_id, {}).get(f.letter, ("", ""))[0],
                    "hint_note": BLANK_HINTS.get(e.event_id, {}).get(f.letter, ("", ""))[1]}
                   for f in e.fields],
        "required": list(dict.fromkeys(ConsoleCore._required_fields_for_event(e.event_id, {})
                                       + _REQUIRED_EXTRA.get(e.event_id, []))),
    }
    for e in AUTHENTIC_EVENTS
]

EXT_CYCLE_GROUPS = list(ext_cycles.CYCLE_GROUPS)
EXT_CYCLE_SPECS = [
    {
        "g": c.g,
        "code": f"X{c.g}",
        "name": c.name,
        "title": c.name,
        "sub": c.sub,
        "group": c.group,
        "summary": c.summary,
        "tool": c.tool,
        "required": [f.letter for f in c.fields if f.required],
        "req_text": "Z (G set by cycle)" if c.g in (15, 16) else "Z (G set by cycle; modal F if none active)",
        "tooltip": (
            f"{c.summary}\nTool: {c.tool}\n"
            f"Required: {'Z (G set by cycle)' if c.g in (15, 16) else 'Z (G set by cycle; modal F if none active)'}"
        ),
        "fields": [
            {
                "letter": f.letter,
                "desc": f.label,
                "hint": "" if f.required else f.hint,
                "hint_note": f.hint_note,
                "required": f.required,
            }
            for f in c.fields
        ],
        "presets": [
            {
                "name": ps.name,
                "fields": {
                    f.letter: ps.values[f.studio_key]
                    for f in c.fields
                    if f.studio_key in ps.values
                },
            }
            for ps in c.presets
        ],
    }
    for c in ext_cycles.EXT_CYCLES
]


def _x_cycle_for_fields(fields: dict) -> ext_cycles.ExtCycleSpec | None:
    raw = str((fields or {}).get("G", "")).strip()
    if not raw or not re.fullmatch(r"\d+(?:\.0+)?", raw):
        return None
    g = int(float(raw))
    return ext_cycles.EXT_CYCLE_BY_G.get(g)


def _spindle_by_line(gcode: str) -> dict[int, float]:
    """Signed programmed RPM (M3 positive) for ordinary units/minute cuts."""
    speed, direction = 0.0, 0
    per_minute = fixed_rpm = True
    in_sub = False
    out = {}
    for n, raw in enumerate(gcode.splitlines(), 1):
        if not in_sub and PLACE_ONLY.fullmatch(raw):
            if direction and speed and per_minute and fixed_rpm:
                out[n] = speed * direction
            continue
        line = re.sub(r"\([^)]*\)", "", raw).split(";", 1)[0].strip().upper()
        if _OSUB_START_RE.match(line):
            in_sub = True
        if in_sub:
            if _OSUB_END_RE.match(line):
                in_sub = False
            continue
        for word, value in re.findall(r"(?<![A-Z_])([GMS])\s*([+-]?\d*\.?\d+|[#\[])", line):
            number = float(value) if value not in ("#", "[") else None
            if word == "S":
                speed = number if number and math.isfinite(number) and number > 0 else 0.0
            elif word == "M":
                if number in (3, 4):
                    direction = 1 if number == 3 else -1
                elif number in (2, 5, 6, 30):
                    direction = 0
            elif number in (93, 94, 95):
                per_minute = number == 94
            elif number in (96, 97):
                fixed_rpm = number == 97
        if direction and speed and per_minute and fixed_rpm:
            out[n] = speed * direction
    return out


def _segments_result(
    segments,
    *,
    workpiece: dict | None = None,
    line_offset: int = 0,
    changes: list[list[int]] | None = None,
    gcode: str = "",
    max_ips: float = DEFAULT_MAX_IPS,
) -> dict:
    """Convert PreviewSegment/Segment sequence to JSON-friendly {segments, bounds}."""
    segs = []
    feeds = line_feeds(gcode)
    spindle = _spindle_by_line(gcode)
    change_lines: list[int] = []
    change_tools: list[int] = []
    if changes:
        ordered = sorted(((int(ln), int(t)) for ln, t in changes), key=lambda pair: pair[0])
        change_lines = [pair[0] for pair in ordered]
        change_tools = [pair[1] for pair in ordered]
    for i, s in enumerate(segments or []):
        # (a millionth of an inch is enough, and a long program is then half as much to send)
        a = [round(float(s.x0), 6), round(float(s.y0), 6), round(float(s.z0), 6)]
        b = [round(float(s.x1), 6), round(float(s.y1), 6), round(float(s.z1), 6)]
        if i == 0 and s.kind == "rapid" and a == [0.0, 0.0, 0.0] and b[:2] == [0.0, 0.0] and b[2] > 0:
            # where the tool is before the program is not known: X0 Y0 Z0 is only assumed, and it can be inside a
            # block that is faced first. Going up from there cuts nothing.
            a = list(b)
        raw_line = int(s.line)
        seg_tool = int(getattr(s, "tool", 0) or 0)
        if seg_tool <= 0 and change_lines:
            idx = bisect_right(change_lines, raw_line)
            if idx > 0:
                seg_tool = max(0, int(change_tools[idx - 1]))
        item = {
            "index": i,
            "type": "rapid" if s.kind == "rapid" else "feed",
            "start": a,
            "end": b,
            "line": raw_line + line_offset,
            "tool": seg_tool,
        }
        arc_c = getattr(s, "arc_c", None)
        if raw_line in spindle:
            # Same segment times as the simulation clock, including rapids.
            # A seek can reconstruct spindle phase without a wall-clock timer.
            item["rpm"] = spindle[raw_line]
            ipm = segment_feed_ipm(s, feeds)
            speed = max_ips if s.kind == "rapid" else min(max_ips, (ipm or FALLBACK_FEED_IPM) / 60)      # as segment_speed() has it
            item["turns"] = round(spindle[raw_line] * math.dist(a, b) / (60 * speed), 6)
            if ipm > 0 and math.isfinite(ipm):
                item["feed_ipm"] = round(ipm, 6)
        if arc_c is not None and s.kind != "rapid":
            # a chord of a G2/G3 arc in the XY plane: its centre and radius, so the solid view cuts the arc
            item["arc"] = [round(float(arc_c[0]), 6), round(float(arc_c[1]), 6), round(float(getattr(s, "arc_r", 0.0)), 6)]
        segs.append(item)
    ends = [list(zip(*(s[e] for s in segs))) for e in ("start", "end")] if segs else []
    bounds = {"min": [min(*map(min, both)) for both in zip(*ends)], "max": [max(*map(max, both)) for both in zip(*ends)]} if segs else None
    if workpiece and bounds:
        bounds = {
            "min": [min(a, b) for a, b in zip(bounds["min"], workpiece["min"])],
            "max": [max(a, b) for a, b in zip(bounds["max"], workpiece["max"])],
        }
    return {"segments": segs, "bounds": bounds}


def _parse_dp_float(val) -> float | None:
    s = str(val or "").strip().rstrip("/")
    if not s:
        return None
    try:
        v = float(s)
    except ValueError:
        return None
    return v if math.isfinite(v) else None


def _parse_dp_tool_num(val) -> int | None:
    s = str(val or "").strip().lstrip("+")
    if not s or s.startswith("-"):
        return None
    if "." in s:
        whole, frac = s.split(".", 1)
        if frac.strip("0"):
            return None
        s = whole or "0"
    if not s.isdigit():
        return None
    if len(s) == 6 and s[:3] == s[3:] and int(s[:3]) > 99:        # as split_tool() in translator/dp_to_gcode/emit.py
        return int(s[:3])
    if len(s) >= 3:
        return int(s[:-2])
    return int(s)


def _clean_num_ctx(v: float) -> int | float:
    if abs(v - round(v)) < 1e-9:
        return int(round(v))
    return round(float(v), 4)


_TOOL_CHANGE_RE = re.compile(r"\bT\s*(\d+)\b[^\n;(]*\bM0?6\b|\bM0?6\b[^\n;(]*\bT\s*(\d+)\b", re.I)


BARE_MOVE = re.compile(r"[GXYZIJF\d.-]+")            # numbers and their letters, and nothing between them


def units_at_first_move(gcode: str) -> str | None:
    """"mm" or "inch", as set when the first move or cycle comes; None when nothing sets it."""
    units = None
    for raw in gcode.splitlines():
        b = re.sub(r"\([^)]*\)|;.*", "", raw)
        for m in _G20_G21_RE.finditer(b):
            units = "mm" if m.group(1) == "21" else "inch"
        if re.search(r"\bcall\b", b, re.I) or re.search(r"\bG0*[0-3](?!\.?\d)[^G]*[XYZ]", b, re.I):
            break
    return units


def _as_json(obj, short: bool = False) -> bytes:
    """An answer as it is sent, in one."""
    return b"".join(long_work.json_parts(obj, short))


class _Moves(dict):
    """A program's moves as they are sent (a million of them take a gigabyte): kept only as long as an answer is made of them."""
    of = box = None         # of which program; what its cuts reach (cut_box())


def tool_changes(gcode: str) -> list[list[int]]:
    """[[ngc_line, tool], ...] for every tool change (T# with M6) in the G-code, in order."""
    return [list(q) for q in _tool_changes(gcode)]


@lru_cache(maxsize=2)            # (each answer about a program asks for them again)
def _tool_changes(gcode: str) -> list[list[int]]:
    out = []
    for i, line in enumerate(gcode.splitlines(), start=1):
        if "6" not in line or PLACE_ONLY.fullmatch(line):
            continue
        m = _TOOL_CHANGE_RE.search(re.sub(r"\([^)]*\)", "", line.split(";", 1)[0]))   # not in comments
        if m:
            out.append([i, int(m.group(1) or m.group(2))])
    return out


@lru_cache(maxsize=2)
def _telling_lines(gcode: str) -> list[str]:
    """the lines that are more than a move"""
    return [ln for ln in gcode.splitlines() if not PLACE_ONLY.fullmatch(ln)]


_OCALL_PROFILE_RE = re.compile(r"o<\s*(dp_[a-z0-9_]+)\s*>\s*call(.*)", re.IGNORECASE)
_BRACKET_ARG_RE = re.compile(r"\[([^\]]+)\]")
_OSUB_START_RE = re.compile(r"^o(?:\d+|<[^>]+>)\s+sub\b", re.IGNORECASE)
_OSUB_END_RE = re.compile(r"^o(?:\d+|<[^>]+>)\s+endsub\b", re.IGNORECASE)
_G20_G21_RE = re.compile(r"\bG0*(20|21)(?!\d)", re.IGNORECASE)
_T_WORD_RE = re.compile(r"\bT\s*(\d+)\b", re.IGNORECASE)


def _eval_sub_args(raw_tail: str, tool_dia_prog: float) -> list[float]:
    vals: list[float] = []
    for expr in _BRACKET_ARG_RE.findall(raw_tail or ""):
        try:
            v = float(_eval_ngc_arg(expr, tool_dia=tool_dia_prog if tool_dia_prog > 0 else 0.25))
            vals.append(v if math.isfinite(v) else 0.0)
        except Exception:
            vals.append(0.0)
    return vals


def infer_gcode_tool_profiles(
    gcode: str,
    base_profiles: dict[int, dict],
    *,
    ini_is_metric: bool = False,
) -> dict[str, dict]:
    """Scale base_profiles to inches and infer shapes for untagged flat tools from G-code subroutine calls."""
    ini_scale = (1.0 / 25.4) if ini_is_metric else 1.0
    out: dict[str, dict] = {}
    for t_key, prof in (base_profiles or {}).items():
        t_num = int(t_key)
        p = dict(prof or {})
        out[str(t_num)] = {
            "shape": str(p.get("shape") or "flat"),
            "diameter": _finite_nonneg(p.get("diameter")) * ini_scale,
            "flutes": int(p.get("flutes") or 0),
            "tip_angle": _finite_nonneg(p.get("tip_angle")),
            "tip_dia": _finite_nonneg(p.get("tip_dia")) * ini_scale,
            "corner_radius": _finite_nonneg(p.get("corner_radius")) * ini_scale,
            "head_height": _finite_nonneg(p.get("head_height")) * ini_scale,
            "neck_dia": _finite_nonneg(p.get("neck_dia")) * ini_scale,
            "explicit": bool(p.get("explicit")),
            **({"from": "thread"} if p.get("from") == "thread" else {}),
        }

    if not gcode or not out:
        return out

    prog_to_inch = 1.0
    active_tool = 0
    in_sub_def = 0
    _BOWL_SUBS = frozenset({
        "dp_oval_bowl",
        "dp_stadium_bowl",
        "dp_dish_sphere",
        "dp_cavity",
        "dp_cavity_hemi",
        "dp_cavity_toroid",
        "dp_cavity_swept",
    })

    for raw_line in _telling_lines(gcode):
        clean = re.sub(r"\([^)]*\)", "", raw_line).split(";", 1)[0].strip()
        if not clean:
            continue
        if _OSUB_START_RE.match(clean):
            in_sub_def += 1
            continue
        if _OSUB_END_RE.match(clean):
            in_sub_def = max(0, in_sub_def - 1)
            continue
        if in_sub_def > 0:
            continue

        for gm in _G20_G21_RE.finditer(clean):
            prog_to_inch = (1.0 / 25.4) if gm.group(1) == "21" else 1.0

        om = _OCALL_PROFILE_RE.search(clean)
        if not om:
            m_tc = _TOOL_CHANGE_RE.search(clean)
            if m_tc:
                active_tool = int(m_tc.group(1) or m_tc.group(2))
            else:
                m_t = _T_WORD_RE.search(clean)
                if m_t:
                    active_tool = int(m_t.group(1))
            continue

        prof = out.get(str(active_tool))
        if not prof or prof["explicit"] or prof["shape"] != "flat":
            continue

        sub = om.group(1).lower()
        dia = prof["diameter"]
        args = _eval_sub_args(om.group(2), dia / prog_to_inch if prog_to_inch > 0 else dia)

        if sub in _BOWL_SUBS:
            prof["shape"] = "ball"
        elif sub == "dp_chamfer":
            # emit.py / linuxcnc/subroutines/dp_chamfer.ngc emits [cx, cy, dia, cw, ang, tipd, ...];
            # also support [x, y, dia, w, tip_d, angle] if angle sits at index 5 and tip_d < 10 at index 4.
            if len(args) > 5 and (10.0 <= args[5] <= 175.0) and not (10.0 <= args[4] <= 175.0):
                raw_tip_d, raw_angle = args[4], args[5]
            elif len(args) == 5 and not (10.0 <= args[4] <= 175.0) and 0.0 < args[4] < 10.0:
                raw_tip_d, raw_angle = args[4], 90.0
            else:
                raw_angle = args[4] if len(args) > 4 else 90.0
                raw_tip_d = args[5] if len(args) > 5 else 0.0
            prof["shape"] = "chamfer"
            prof["tip_dia"] = max(0.0, raw_tip_d * prog_to_inch)
            prof["tip_angle"] = raw_angle if 10.0 <= raw_angle <= 175.0 else 90.0
        elif sub == "dp_tslot":
            prof["from"] = "slot"          # its words say nothing of its shape: the neck is a guess (undercut_check.js)
            slot_w = args[4] if len(args) > 4 else 0.0
            if len(args) >= 15:
                head_h = args[7] if args[7] > 0.0 else (args[10] if args[10] > 0.0 else 0.0)
            elif len(args) > 10:
                head_h = args[10]
            elif len(args) > 7:
                head_h = args[7]
            else:
                head_h = 0.0
            prof["shape"] = "tslot"
            prof["head_height"] = max(0.02, head_h * prog_to_inch) if head_h > 0.0 else (dia * 0.35)
            prof["neck_dia"] = (
                min(dia * 0.6, max(0.02, slot_w * prog_to_inch * 0.85))
                if slot_w > 0.0
                else (dia * 0.45)
            )
        elif sub in ("dp_thread_mill", "dp_npt_thread_mill"):
            pitch = args[3] if len(args) > 3 else 0.0
            prof["shape"] = "tslot"
            prof["from"] = "thread"
            if dia > 0.0:
                prof["head_height"] = (
                    max(0.02, min(dia * 0.35, pitch * prog_to_inch * 0.85))
                    if pitch > 0.0
                    else (dia * 0.35)
                )
            else:
                prof["head_height"] = max(0.02, pitch * prog_to_inch * 0.85) if pitch > 0.0 else 0.0
            prof["neck_dia"] = dia * 0.55

    return out


def cut_box(segs: list[dict]) -> tuple[list[float], list[float]] | None:
    """what the cutting moves reach, [low, high]; None: there are none"""
    cuts = [s for s in segs if s["type"] != "rapid"]
    if not cuts:
        return None
    ends = [list(zip(*(s[e] for s in cuts))) for e in ("start", "end")]
    return [min(*map(min, both)) for both in zip(*ends)], [max(*map(max, both)) for both in zip(*ends)]


def workpiece_for(sidecar: dict | None, segs: list[dict], margin: float = 0.0, box: tuple | None = None) -> dict | None:
    """The workpiece to draw: the stock block (and part outline) from the program's .cad.json
    sidecar, or a block estimated from the cutting moves (marked estimated). In inches, as the
    moves (segs) and the tool table are, whatever the units of the program."""
    if sidecar and sidecar.get("stock_bbox"):
        bb = sidecar["stock_bbox"]
        try:
            if isinstance(bb, dict):
                lo = [float(bb[k][0]) for k in "xyz"]
                hi = [float(bb[k][1]) for k in "xyz"]
            else:
                lo, hi = [float(v) for v in bb[0]], [float(v) for v in bb[1]]
        except (KeyError, IndexError, TypeError, ValueError):
            lo = hi = None
        if lo and hi:
            metric = str(sidecar.get("units") or "").lower().startswith("mm")
            k = 1 / 25.4 if metric else 1.0
            edges = [[float(v) for v in e[:6]]                  # always inches (part_features.edges, TO_INCH in the script)
                     for e in (sidecar.get("edges") or []) if len(e) >= 6][:4000]
            return {"min": [v * k for v in lo], "max": [v * k for v in hi], "edges": edges,
                    "estimated": False, "source": Path(sidecar.get("sidecar_path") or "").name,
                    "material": sidecar.get("material") or "", "units": "mm" if metric else "inch"}         # units: as the part was described
    box = box or cut_box(segs)          # (box: worked out before, for a long program)
    if box is None:
        return None
    lo, hi = list(box[0]), list(box[1])
    for k in (0, 1):                      # the moves are the cutter centre: add its radius
        lo[k] -= margin
        hi[k] += margin
    # the top is taken as Z0 when the cuts go below it (feeds down to a reference plane above
    # the part don't count), otherwise the highest cut
    top = 0.0 if lo[2] < 0 else hi[2]
    # (a little under the deepest cut: its floor is to be seen, and is not taken for a way through)
    return {"min": [lo[0], lo[1], min(lo[2] - 0.05, top - 0.01)], "max": [hi[0], hi[1], top], "edges": [],
            "estimated": True, "source": "", "material": (sidecar or {}).get("material") or ""}


def machine_state_label(st: MachineState, *, in_sim: bool, sim_active: bool, sim_held: bool) -> tuple[str, str]:
    """(banner text, state key) for the machine-state banner (same rules as the GTK console)."""
    if st.estop:
        return ("E-STOP", "estop")
    if st.tool_change:
        # LinuxCNC is waiting in M6 for the operator: say so even under SIMULATE, where
        # CYCLE START then confirms the tool change and does not start a dry run.
        return ("TOOL CHANGE", "tc")
    if in_sim:
        if sim_active and sim_held:
            return ("SIM HELD", "sim")
        return ("SIM RUNNING" if sim_active else "SIMULATE", "sim")
    if not st.machine_on:
        return ("POWER OFF", "off")
    if not st.all_homed:
        return ("NOT HOMED", "unhomed")
    if st.tool_change:
        return ("TOOL CHANGE", "tc")
    if st.paused:
        return ("HELD", "hold")
    if st.interp_state != "IDLE":
        return ("RUNNING", "run")
    return ("READY", "idle")


def assistant_script(raw: dict) -> str:
    """The build123d script the AI assistant made a program from (its .cad.json "script"), as a PART page
    script: its command-line half (main, which exports files) is replaced by the part and its units."""
    text = str(raw.get("script") or "")
    if "def build_part(" not in text:
        return ""
    body = re.split(r"^def main\(", text, maxsplit=1, flags=re.M)[0].rstrip()
    body = re.sub(r"^(import (argparse|json)|from pathlib import Path)\n", "", body, flags=re.M)
    body = body.replace("from build123d import *\n", "from build123d import *\nfrom mill import *\n", 1)
    unit = "mm" if str(raw.get("units") or "").lower().startswith("m") else "inch"
    marks = "engravings()\n" if re.search(r"^def engravings\(", body, re.M) else ""        # the letters: mill.py's engrave()
    return f'{body}\n\nunits("{unit}")\npart = build_part()\n{marks}setup("top")\n'


def part_script(raw: dict) -> str:
    """The Python of the part in a .cad.json, "" when there is none"""
    return str(raw.get("part_script") or assistant_script(raw))


def drawing_file(side: Path, kind: str) -> Path:
    """NAME.cad.step, NAME.cad.dxf or NAME.cad.svg beside NAME.cad.json: the drawing a program's part comes from. Not NAME.step: that
    may well be the person's own drawing in the same folder."""
    return side.with_name(f"{side.name[:-len('.cad.json')]}.cad.{kind}")


AI_KEYS = frozenset({"key", "key_try", "key_model", "key_limit"})        # of /api/ai: who may, see do_POST
DRAWINGS = ("step", "dxf", "svg")
# a script that dxf_design.js wrote: it needs no file, the drawing is kept to look at it again
FROM_DXF, FROM_SVG = "# From a DXF drawing:", "# From an SVG drawing:"
# and one that build_design.js wrote: the part was put together on the page
FROM_FORM = "# Built on the page"
# and one with several parts that are cut out of one plate (planner/several-parts/part_nest.js)
FROM_PLATE = "# Several parts out of one plate"


def drawing_of(raw: dict, side: Path | None) -> tuple[str, str, Path] | None:
    """(kind, the name it came with, the file) of the drawing kept with a program; None: there is none"""
    for kind in DRAWINGS:
        drawn = raw.get(f"part_{kind}")
        if isinstance(drawn, dict) and side is not None and drawing_file(side, kind).is_file():
            return kind, str(drawn.get("name") or drawing_file(side, kind).name), drawing_file(side, kind)
    return None


def copy_drawings(side: Path, to: Path) -> None:
    for kind in DRAWINGS:
        if drawing_file(side, kind).is_file():
            shutil.copyfile(drawing_file(side, kind), drawing_file(to, kind))


def _is_turn(t) -> bool:
    """{"rows": 3 x 3, "shift": 3}: how a second side's program lies in the coordinates of the first (part_program.turnBetween)"""
    def three(v) -> bool:
        return isinstance(v, list) and len(v) == 3 and all(isinstance(q, (int, float)) and not isinstance(q, bool) and math.isfinite(q) for q in v)
    return isinstance(t, dict) and three(t.get("shift")) and isinstance(t.get("rows"), list) and len(t["rows"]) == 3 and all(three(r) for r in t["rows"])


FACES = ("+X", "-X", "+Y", "-Y", "+Z", "-Z")


# where a material's key is no word (wordOf() in planner/speeds-and-feeds/part_materials.js)
MATERIAL_WORDS = {"alloy": "alloy steel", "prehard": "pre-hard steel", "toolsteel": "tool steel", "iron": "cast iron", "board": "tooling board", "composite": "G10 or carbon plate"}


def block_words(raw: dict) -> str:
    """The block of a program that is made from a part, in a few words: "100 x 75 x 12 mm, aluminum" """
    size, cam = raw.get("stock"), raw.get("part_cam")
    if not raw.get("part_script") or not isinstance(size, dict) or not all(isinstance(size.get(a), (int, float)) and 0 < size[a] < 1e5 for a in "xyz"):
        return ""
    mm = raw.get("units") == "mm"
    material = str(cam.get("material") or "") if isinstance(cam, dict) else ""
    return " \u00d7 ".join(f"{round(size[a], 1 if mm else 3):g}" for a in "xyz") + (" mm" if mm else " in") + (f", {MATERIAL_WORDS.get(material, material)}" if re.fullmatch(r"[a-z ]{2,20}", material) else "")


VISE_KINDS = ("six9",)                   # those of planner/holding/vise_body.js beside an ordinary one


def clean_vise(v) -> dict | str:
    """What somebody says of the shop's vise, in inches: {stop: left | right, fixed: back | front, open, wide, high, parallels: [heights], slots?: how far the table's T-slots are apart} (cleanVise() in planner/holding/part_hold.js); or what is wrong with it, in words."""
    if not isinstance(v, dict) or v.get("stop") not in ("left", "right") or v.get("fixed") not in ("back", "front"):
        return "The vise: say on which side its stop is, and which jaw stands still"
    number = lambda x: isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)  # noqa: E731
    for key, name, low, high in (("open", "How far it opens", 0.5, 60), ("wide", "How wide its jaws are", 0.5, 60), ("high", "How high its jaws are", 0.2, 20)):
        if not number(v.get(key)) or not low <= v[key] <= high:
            return f"{name}: type a number, such as 6 or 1.75"
    heights = v.get("parallels") if isinstance(v.get("parallels"), list) else []
    if len(heights) > 24 or not all(number(p) and 0 < p < v["high"] for p in heights):
        return "The parallels: type their heights, lower than the jaws, such as 1 1/4, 1 1/2"
    # (for a plate that is screwed down on the table: bolted.js)
    slots = v.get("slots", 0)          # (what the page could not read comes as null: that is said)
    if not number(slots) or (slots and not 0.5 <= slots <= 20):
        return "The T-slots of the table: type how far they are apart from middle to middle, such as 3 or 4.33, or nothing"
    return {**({"kind": v["kind"]} if v.get("kind") in VISE_KINDS else {}), **({"slots": round(float(slots), 5)} if slots else {}), "stop": v["stop"], "fixed": v["fixed"], **{k: round(float(v[k]), 5) for k in ("open", "wide", "high")}, "parallels": sorted({round(float(p), 5) for p in heights})}


HOLDER_SHAPES = ("small", "large", "mill", "drill", "face")


def clean_holder(v) -> str | list | None:
    """What a tool sits in: the name of a shape of planner/tools/holder.js, or rows of [wide below, wide above, high] in inches from the tool's end upwards. None: it is neither"""
    if isinstance(v, str):
        return v if v in HOLDER_SHAPES else None
    number = lambda x, low, high: isinstance(x, (int, float)) and not isinstance(x, bool) and low <= x <= high  # noqa: E731
    if not isinstance(v, list) or not 0 < len(v) <= 8 or not all(isinstance(r, list) and len(r) == 3 and number(r[0], 0.05, 12) and number(r[1], 0.05, 12) and number(r[2], 0.02, 20) for r in v):
        return None
    return [[round(float(x), 5) for x in r] for r in v]


def clean_holders(v) -> dict:
    """All that is kept of holders: {"nose": {"d", "long"}, "tools": {number: {"d": the cutter's diameter it was said for, "is": clean_holder()'s}}}, what can't be read left out"""
    v = v if isinstance(v, dict) else {}
    number = lambda x, low, high: isinstance(x, (int, float)) and not isinstance(x, bool) and low <= x <= high  # noqa: E731
    nose, some = v.get("nose"), v.get("tools") if isinstance(v.get("tools"), dict) else {}
    tools = {str(k): {"d": round(float(q["d"]), 5), "is": is_} for k, q in some.items() if re.fullmatch(r"\d{1,5}", str(k)) and isinstance(q, dict) and number(q.get("d"), 0, 20) and (is_ := clean_holder(q.get("is"))) is not None}
    return {**({"nose": {"d": round(float(nose["d"]), 5), "long": round(float(nose["long"]), 5)}} if isinstance(nose, dict) and number(nose.get("d"), 0.5, 20) and number(nose.get("long"), 0.2, 40) else {}), **({"tools": tools} if tools else {})}


def design_origin(raw: dict, side: Path | None) -> dict:
    """Where a program comes from, for the program list: {"from": [...], "prompt", "picture", "step", "dxf", "svg"}.

    from holds, in this order: "prompt" (the assistant made it from words or a picture), "step" (its part is a
    STEP file), "dxf" or "svg" (its part is made from a flat drawing), "built" (its part was put together on the page), "python" (its part is a build123d
    script somebody wrote), "gcode" (there is no part: nothing to compare the cut with)."""
    made = raw.get("made_from") if isinstance(raw.get("made_from"), dict) else {}
    prompt = made.get("kind") in ("words", "picture") or bool(raw.get("part_spec") and raw.get("script"))
    drawn = drawing_of(raw, side)
    script = bool(str(raw.get("part_script") or "").strip() or assistant_script(raw))
    if str(raw.get("part_script") or "").startswith(FROM_PLATE):
        notes = raw.get("part_notes") if isinstance(raw.get("part_notes"), list) else []
        return {"from": ["plate"], "prompt": "", "picture": False, **{kind: "" for kind in DRAWINGS}, "based": "", "other_side": False, "left": False, "built": False,
                "title": next((str(x)[:120] for x in notes if str(x).endswith(" out of one plate")), "Several parts out of one plate"), "block": block_words(raw), "example": raw.get("example") is True}
    # (made_from "sizes": another program's part with other sizes, "side": another side of it, "face" says which, and without that it
    # is the opposite one; "based" is that program)
    kinds = ["prompt"] if prompt else []
    if drawn:
        kinds.append(drawn[0])
    elif not script:
        kinds.append("gcode")
    elif not prompt:
        kinds.append("built" if str(raw.get("part_script") or "").startswith(FROM_FORM) else "python")
    return {"from": kinds, "prompt": str(made.get("text") or "")[:300] if made.get("kind") not in ("sizes", "side") else "", "picture": made.get("kind") == "picture",
            **{kind: drawn[1] if drawn and drawn[0] == kind else "" for kind in DRAWINGS},
            "based": str(made.get("text") or "")[:80] if made.get("kind") in ("sizes", "side") else "",
            **({"body": int(body[1])} if drawn and drawn[0] == "step" and (body := re.search(r"^part = step\([^)\n]*\bbody=(\d{1,4})", str(raw.get("part_script") or ""), re.M)) else {}),       # (of a file with several)
            **({"mark": str(raw["part_step"].get("mark") or "")[:16]} if drawn and drawn[0] == "step" else {}),       # (which drawing of that name)
            **({"up": up[1]} if drawn and drawn[0] == "step" and (up := re.search(r'^part = step\([^)\n]*\bup="([-+][XYZ])"', str(raw.get("part_script") or ""), re.M)) and up[1] != "+Z" else {}),
            "other_side": made.get("kind") == "side", **({"turn": made["turn"]} if made.get("kind") == "side" and _is_turn(made.get("turn")) else {}),
            **({"face": made["face"], "called": str(made.get("called") or "")[:10]} if made.get("kind") == "side" and made.get("face") in FACES else {}),
            "left": made.get("kind") == "side" and made.get("left") is True,        # its first side leaves metal on
            "built": "built" in kinds,
            "title": _cut_at_word(str(raw.get("title") or ""), 160), "block": block_words(raw),
            "example": raw.get("example") is True}


def _cut_at_word(text: str, most: int) -> str:
    """No longer than that, and never in the middle of a word."""
    text = text.strip()
    return text if len(text) <= most else (text[: most - 1].rsplit(" ", 1)[0].rstrip(" ,;:.") or text[: most - 1]) + "\u2026"


def _joined(parts: dict[str, str]) -> str:
    return "{" + ",".join(f'"{k}":{v}' for k, v in parts.items()) + "}"


class WebConsole:
    def __init__(self, backend, *, attach: bool = False, default_program: str | None = None):
        """attach: keep the program a running LinuxCNC already has. default_program: the catalog
        program loaded at start (None, or not in the catalog: the core's blank starter program)."""
        self.backend = backend
        self._before: dict | None = None    # what the last new size replaced: {title, files} (see _go_back)
        self._opened_file = ""              # the catalog file last loaded (see _file_title)
        self.core = ConsoleCore(backend)
        self._lock = threading.RLock()
        self._prog_key = None
        self._live_test_mode = "TM0"
        self._pending_load = False      # editor changes made while the machine was busy
        self._kept: tuple = (None, "")  # _kept_back()'s answer, and what for
        self._kept_at = -math.inf
        self._refused = None            # the version of a loaded G-code file that an edit should have replaced, and did not
        self._seen: tuple = (None, None)        # (edit version, loaded version) when _kept_back() last looked
        self._edit_ver = None           # the loaded version that came from an edit, not from opening a program
        self._from_asked = -math.inf    # when a start that would lose the place after a measured tool was last held back
        self._from_src: tuple = (None, "")      # the G-code self._from is a line of, and its version
        self._pending_tool_reload = False
        self._reload_next = 0.0         # not asked again before
        self._demo_zeros: dict = {}     # the demo's kept zeros: never the machine's file
        self._lens: ToolLengths | None = None   # read when first asked for
        self.probe = TouchProbe(self)           # zero with a touch probe (touch_probe.py)
        self.setter = ToolSetter(self)          # lengths on a tool setter (tool_setter.py)
        self.inspect = PartProbe(self)          # sizes of the finished part, and where a piece sits (part_probe.py)
        self.finders = (self.probe, self.setter, self.inspect)        # what measures with the probe input (touch_moves.py)
        self.air = AirRun(self, workpiece_for)  # the whole program so much higher that nothing is touched (air_run.py)
        self.turns = Turns(self)                # a program for a whole part, at its turns (turned_zero.py)
        self._run_over = True
        self.before = Before(self)              # its tools, its spindle, its own tool change, before every start (before_run.py)
        self.check = MachineCheck(self, lambda: TOOLS_OUT_FILE.with_name("machine_checks.json"))      # how true the mill itself is (check_machine.py)
        self._from: dict | None = None  # {tool, line, version}: the next start begins at this tool change
        self._again: dict | None = None # the same, offered after a run that was given up
        self._ran: tuple = (-9.0, 0, None)      # when a program last ran, on which line, which version
        self._cut_to: dict | None = None        # how far it came: see cut_to in state_dict()
        self._stops: tuple = (None, [])         # (program version, its tool changes: see _program_stops)
        self._tools_rev = 0
        self.backend.tools_out = self.tools_out
        self.backend.mills_are = self.mills_are
        self.backend.spindle_is = self.spindle
        self._mdi_log: list[dict] = []
        self._jog_hold: dict[int, float] = {}   # axis -> monotonic deadline of a continuous jog
        self._jog_lock = threading.Lock()       # guards _jog_hold and _wd_notes (never held for long)
        self._wd_notes: list[str] = []          # jog-watchdog messages for the tick to log
        self._going_home: float | None = None   # monotonic start of a GO HOME move, None when none runs
        self.hardware = Hardware(self.backend)  # whether something can really move
        self._stood: tuple = ((), -math.inf)    # where the axes stood last, and since when: see _moving
        self._live = LiveProgress()             # where a LIVE run really is (live_progress.py)
        self.runs = RunLog(sim=True)            # what was cut; main() gives a LinuxCNC its file
        self.alerts = Alerts(self)              # calls the operator (alerts.py); main() gives it its files
        self._run_said: dict = {}               # what the last start said: {from, from_tool, plan, material}
        self.facts = ShopFacts(lambda: TOOLS_OUT_FILE.with_name("shop.json"), lambda: str(self.backend.tool_table_path.resolve()))
        self.shelf = ShopShelf(self.facts)          # what lies on the shelf, and the first set-up (shop_shelf.py)
        self.costs = ToolCosts(self.facts)
        self.levels = tool_levels.ToolLevels(self, lambda: Path(self._demo_tool_tmp) if self._demo_tool_tmp else TOOLS_OUT_FILE.parent)      # (a demo's library goes with its table)
        self.jobs = Jobs(self)                  # today's jobs; main() gives them a file beside the log
        self.states = PartStates(self)          # the earlier states of each part; main() gives them a folder beside the programs
        self.papers = Papers(lambda: TOOLS_OUT_FILE.with_name("papers") / "papers.json", lambda: self.jobs, lambda: self.backend.list_catalog())      # quotes and invoices
        self.blocks = OwnBlocks(lambda: TOOLS_OUT_FILE.with_name("blocks.json"))      # somebody's own patterns for parts built by hand
        self.photos = Photos(self)              # of the clamped part, beside its program
        self.small = SmallPictures(self, part_script)        # of the finished parts, for the program list
        self._came = program_list.read()            # what came with the page (the list puts somebody's own programs first)
        self.listens = ("127.0.0.1", 0)         # where the console answers; main() says it
        self._run_of: tuple = (None,)           # (program version, its segments, the last cut, its last line, line -> source line)
        self._mark_of: tuple = (None, "")       # (program version, the mark of its text)
        self._ai_lock = threading.RLock()
        self._ai_bridge = None
        self._ai_svc = None
        self._taken_model: dict | None = None   # the assistant's Python part a page is building
        self._ai_error = ""
        self._switches: tuple = ("", [])        # (the INI, which axes go to a switch when they are homed)
        core_check = getattr(self, "core", None)
        if core_check is not None:
            core_check.home_is_down = self._home_is_down
        self._ai_events: list[dict] = []
        self._ai_live_thought = ""
        self._ai_live_reply = ""
        self._ai_now: dict = {}                    # what it hears or makes at this moment (ai_now())
        self._ai_told = 0.0                        # when the pages were last told that words came
        self._ai_rev = 0
        self._cad_rev = 0
        self._ai_cad_preview: dict | None = None
        self._demo_tool_tmp: str | None = None
        if type(backend).__name__ == "MockBackend" and getattr(backend, "_explicit_tool_table_path", None) is None:
            src_tbl = backend.tool_table_path
            tmp_dir = tempfile.mkdtemp(prefix="dpweb-tools-")
            copy_tbl = Path(tmp_dir) / "tool.tbl"
            if src_tbl.is_file():
                shutil.copyfile(src_tbl, copy_tbl)
            backend._explicit_tool_table_path = copy_tbl
            self._demo_tool_tmp = tmp_dir
            weakref.finalize(self, shutil.rmtree, tmp_dir, True)
        self._stop = threading.Event()
        self._state_json = "{}"
        self._state_parts: dict[str, str] = {}  # the same, each of its values as JSON (see wait_change())
        self._state_seq = 0
        self._cond = threading.Condition()
        self._next_push = 0.0
        self._last_json = ""
        self._passed = -math.inf                # when the state was last looked at to the end, changed or not (see fresh())
        self._faults: list[str] = []
        self._fault_total = 0                  # entries ever put in _faults (the page shows new ones)
        self._fault_log_path: Path | None = None
        self._err_seen = int(getattr(backend, "_error_total", 0))
        st = backend.poll()
        if self._is_real(st):
            self._fault_log_path = FAULT_LOG
        if st.program_file and (attach or self._is_real(st)):
            self.core.sync_from_backend_program()       # keep what LinuxCNC has open
        elif self._is_real(st):
            # A real machine opens with nothing loaded: no demo part and no starter program is
            # sent to LinuxCNC, so CYCLE START answers "No program loaded" until the operator
            # loads one from CATALOG or the editor.
            pass
        else:
            p = self._catalog_path(default_program) if default_program else None
            if p is None or not self._load_catalog_file(p)[0]:
                backend.load_program_text(self.core._current_dp_text(), name=f"{self.core.prog_name}.DP")
        self._thread = threading.Thread(target=self._run, name="dp-web-tick", daemon=True)
        # The jog watchdog runs on its own thread when the backend has a stop channel, so a
        # tick held up behind the console lock cannot keep a jog running (see _wd_check).
        self._wd_thread = threading.Thread(target=self._wd_run, name="dp-web-jog-watchdog", daemon=True)

    # ------------------------------------------------------------------ tick
    def start(self) -> None:
        if hasattr(self.backend, "guard_jogs"):
            self.backend.guard_jogs()
        self._thread.start()
        if hasattr(self.backend, "stop_now"):
            self._wd_thread.start()

    def _stop_now(self, kind: str, axes=(0, 1, 2)) -> None:
        """Send a stop on the backend's stop channel (LinuxCNC) before the console lock is taken.
        Backends without one (the mock) are left to the normal path."""
        if kind != "jog" or len(axes) == 3:         # (a jog button let go is no stop)
            for f in self.finders:
                f.stop()
            self.air.stop()
            self.check.stop()
        fn = getattr(self.backend, "stop_now", None)
        if fn is not None:
            try:
                fn(kind, axes)
            except Exception as exc:  # the normal path still sends it
                print(f"[convomill-web] stop_now({kind}) failed: {exc}", file=sys.stderr)

    def _wd_run(self) -> None:
        while not self._stop.wait(WATCHDOG_S):
            try:
                self._wd_check()
            except Exception as exc:
                print(f"[convomill-web] jog watchdog error: {exc}", file=sys.stderr)

    def _wd_check(self, now: float | None = None) -> list[int]:
        """The watchdog thread's pass: stop continuous jogs whose page stopped holding them, on
        the stop channel and without the console lock. Returns the axes stopped."""
        now = time.monotonic() if now is None else now
        with self._jog_lock:
            late = [a for a, dl in self._jog_hold.items() if now > dl]
            for a in late:
                self._jog_hold.pop(a, None)
            held = bool(self._jog_hold)
        if held and hasattr(self.backend, "jog_beat"):
            self.backend.jog_beat()
        if late:
            self._stop_now("jog", late)
            with self._jog_lock:
                self._wd_notes.extend(f"Jog {'XYZ'[a]} stopped: the page stopped holding it (connection lost?)"
                                      for a in late)
        return late

    def stop(self) -> None:
        with self._jog_lock:
            held = list(self._jog_hold)
            self._jog_hold.clear()
        if held:
            self._stop_now("jog", held)
        self._stop.set()
        with self._lock:
            self.runs.close()
            self.alerts.close()
        if self._ai_svc is not None:
            try:
                self._ai_svc.close()
            except Exception:
                pass
            self._ai_svc = None
        if self._demo_tool_tmp is not None:
            shutil.rmtree(self._demo_tool_tmp, ignore_errors=True)
            self._demo_tool_tmp = None

    def _core_tick(self, st: MachineState) -> None:
        """Keep the ConvoMill core aligned with the backend program; advance a dry run."""
        core = self.core
        pver = core.backend.program_version()
        if self._prog_key is None or self._prog_key[0] != pver:
            info = core.backend.program_info()
            key = (pver, str(info.get("ngc_path") or ""), str(info.get("title") or ""))
            if self._prog_key is not None and key != self._prog_key and (key[1] or key[2]):
                core.sync_from_backend_program()
                core.reset_dry_run()
            self._prog_key = key
        if st.interp_state != "IDLE" and core.setup_tm != "TM3" and (core.gfx_sim_active or core.gfx_sim_done):
            core.reset_dry_run()
        core.step_dry_run(state=st)
        if self._pending_load and self._machine_idle(st):
            self.sync_program_to_backend()
        if self._pending_tool_reload and self._machine_idle(st) and time.monotonic() >= self._reload_next:
            self._pending_tool_reload = not self.backend.reload_tool_table()[0]
            self._reload_next = time.monotonic() + 5.0 if self._pending_tool_reload else 0.0          # (it may take a second to say no)
            self._tools_rev += 1

    @staticmethod
    def _machine_idle(st: MachineState) -> bool:
        return st.interp_state == "IDLE" and not st.paused and not st.tool_change

    def sync_program_to_backend(self) -> tuple[bool, str]:
        """Load the core's ConvoMill program into LinuxCNC if it differs from what is loaded
        (same rule as the GTK console before CYCLE START)."""
        core = self.core
        edited = self._pending_load
        self._pending_load = False
        with core._lock:
            if not core.prog_blocks:
                return True, ""
            cur_dp = core._current_dp_text()
            name = core.prog_name or "P0000001"
            units, extra = core._loaded_units, core._loaded_extra_offsets
        info = self.backend.program_info()
        if info.get("source_text") and not info.get("is_dp") and not edited:
            return True, ""      # a G-code file is loaded and nothing was edited: keep it, also one without moves to draw
        loaded_src = str(info.get("source_text") or "").strip()
        loaded_title = str(info.get("title") or "").strip().upper().removesuffix(".DP")
        if info.get("segments") and loaded_title == name.upper() and loaded_src == cur_dp.strip():
            return True, ""
        ok, msg = self.backend.load_program_text(cur_dp, name=f"{name}.DP", units=units, extra_offsets=extra)
        if not ok and edited:
            self._refused = self.backend.program_version()
            self._kept_at = -math.inf
        if edited:
            self._edit_ver = self.backend.program_version()
        if ok:
            info = self.backend.program_info()
            self._prog_key = (self.backend.program_version(), str(info.get("ngc_path") or ""), str(info.get("title") or ""))
        else:
            core.set_notice(msg or "Program compile/load error")
        return bool(ok), str(msg or "")

    def _run(self) -> None:
        while not self._stop.is_set():
            t0 = time.monotonic()
            try:
                self.tick_once()
            except Exception as exc:  # keep serving; report in the log
                print(f"[convomill-web] tick error: {exc}", file=sys.stderr)
            self._stop.wait(max(0.0, TICK_S - (time.monotonic() - t0)))

    def tick_once(self) -> None:
        """One pass of the tick loop: poll, watchdogs, core, and the state push when it is due.
        The tick thread calls it every TICK_S; the offline page (online-copy/host.py) calls it from
        a browser timer, since Pyodide has no threads."""
        t0 = time.monotonic()
        with self._lock:
            st = self.backend.poll()
            self._jog_watchdog(st)
            self._collect_faults()
            self._go_home_watch(st)
            self._core_tick(st)
            for f in self.finders:
                f.tick(st)
            self._runs_tick(st)
            self.air.tick(st)
            self.alerts.tick(st)
            t_sample = time.monotonic()     # when this position was true
            if t0 >= self._next_push:
                self._next_push = t0 + STREAM_S
                d = self.state_dict(st)
                parts = {k: json.dumps(v, separators=(",", ":")) for k, v in d.items()}
                js = _joined(parts)
                if js != self._last_json:
                    self._last_json = js
                    # "t": sample time (s, monotonic) so the page can play positions back
                    # at their real pace instead of at the uneven pace they arrive
                    parts["t"] = json.dumps(round(t_sample, 4))
                    with self._cond:
                        self._state_json, self._state_parts = _joined(parts), parts
                        self._state_seq += 1
                        self._cond.notify_all()
                self._passed = t_sample         # (after it: whoever hears that the state is of now has got it)

    def _runs_tick(self, st: MachineState, now: float | None = None, wall: float | None = None) -> None:
        """Tell the run log (run_log.py) what the machine does. Moves typed in, jogging and SIMULATE are no runs."""
        log = self.air.log if self.air.running() else self.runs         # a run in the air is no cut
        on = st.task_mode == "AUTO" and not self._machine_idle(st) and st.machine_on and not st.estop
        if not st.connected or not (on or log.now or log.waiting) or (on and not log.now and self._sim_flags(st)[0]):
            return
        ver = self.backend.program_version()
        if self._run_of[0] != ver:
            info = self.backend.program_info()
            segs = info.get("segments") or []
            self._run_of = (ver, segs, next((i for i in range(len(segs) - 1, -1, -1) if segs[i].kind != "rapid"), -1), int(segs[-1].line) if segs else 0, info.get("source_map") if info.get("is_dp") else None)
        _ver, segs, last, last_line, source = self._run_of
        live, upper = self._live, max(int(st.raw_exec_line or st.exec_line or 0), self.backend.run_from)
        ngc = live.line if live.line and not log.taken_up else upper       # (where it is on the path is not known of a run that was begun before this console)
        if st.tool_change and self._stops[0] == ver:       # it waits at the change itself, some lines after the last move
            ngc = next((q["line"] for q in self._stops[1] if q["tool"] == int(st.tool_change_number or 0) and q["line"] >= max(1, ngc)), ngc)
        k = 25.4 if getattr(self.backend, "ini_is_metric", False) else 1.0
        i, lost, over, there = live.idx, log.taken_up or live.lost > 2, False, True
        if segs:
            s, end = segs[min(i, len(segs) - 1)], segs[-1]
            if live.last_pos is not None and live.key == ver and not log.taken_up:
                left = (1 - live.frac) * math.dist((s.x0, s.y0, s.z0), (s.x1, s.y1, s.z1))
                over = i > last or (i == last and left <= abs(float(st.feed_rate or 0)) / k / 60 * 0.3 + 0.02)
            # the place on the path can be behind (holes of one line) or not be known (turned axes, a radius offset at the machine)
            there = math.dist([v / k for v in st.pos_work], (end.x1, end.y1, end.z1)) < 0.05 or (lost and upper >= last_line)
        log.look(time.monotonic() if now is None else now, Look(
            on=on, held=st.paused or st.interp_state == "PAUSED" or st.feed_override <= 0, change=int(st.tool_change_number or 0) if st.tool_change else None,
            tool=int(st.tool_in_spindle or 0), feed=int(st.feed_override), speed=int(st.spindle_override), cutting=not segs or lost or s.kind != "rapid",
            line=int((source or {}).get(ngc, 0)) if source is not None else ngc, ngc=ngc, over=over, there=there, faults=self._fault_total, estop=st.estop, power=st.machine_on, file=str(st.program_file or "")), self._run_begins, wall)
        if log.now:
            self._run_over = bool(log.now["over"] or (on and log.now["there"]))

    def _run_begins(self) -> dict:
        said, self._run_said, info = self._run_said, {}, self.backend.program_info()
        name = self._file_title(info)
        name = next((p.name for p in self.backend.list_catalog() if p.name.lower() == name.lower()), name)      # as the file is written
        if not self.air.running():
            self.states.ran(info)
        return {"program": name, "mark": self._mark(info), "from": self.backend.run_from, **(said if said.get("from", 0) == self.backend.run_from else {})}

    def _mark(self, info: dict) -> str:
        """What the loaded program is known by: another one once somebody changed what it does."""
        if self._mark_of[0] != info.get("version"):
            text = str(info.get("source_text") or "")
            self._mark_of = (info.get("version"), program_mark(text, bool(info.get("is_dp")))[:16] if text.strip() else "")
        return self._mark_of[1]

    def runs_dict(self, program: str = "") -> dict:
        info = self.backend.program_info()
        return {"sim": self.runs.sim, "now": {"program": self._file_title(info), "mark": self._mark(info)}, "runs": self.runs.newest(program)}

    def runs_action(self, req: dict) -> dict:
        with self._lock:
            if req.get("action") != "said":
                return {"ok": False, "message": f"unknown action '{req.get('action')}'"}
            ok = self.runs.said(req.get("id"), req.get("tool"), req.get("as"))
            return {"ok": ok, "message": "" if ok else "That run is not in the list any more"}

    # What only the shop can say: what work costs, and since when a cutter is in use (shop_facts.py). Without a file for the runs
    # (the demo, the online copy) nothing is said about a cutter: it would be forgotten the next time.
    def shop_dict(self) -> dict:
        return {"price": self.facts.price(), "wear": self.facts.wear(self.runs.newest(), self.runs.sim) if self.runs.path is not None else None, **self.shelf.says(), "costs": self.costs.said()}

    def shop_action(self, req: dict) -> dict:
        with self._lock:
            act, ok, msg = req.get("action"), False, f"unknown action '{req.get('action')}'"
            if act == "price":
                ok, msg = self.facts.set_price({k: v for k, v in req.items() if k != "action"})
            elif act == "shelf":
                ok, msg = self.shelf.action(req)
            elif act == "first":
                ok, msg = self.shelf.set_first(req)
            elif act in ("new", "good"):
                n = req.get("tool")
                if not isinstance(n, int) or isinstance(n, bool) or n not in {int(e.tool) for e in self.backend.read_tool_table()}:
                    msg = f"T{n} is not in the tool table"
                elif act == "good":
                    ok, msg = self.facts.good_for(n, req.get("minutes"))
                else:
                    ok, msg = self._new_cutter(n, req)
            elif act == "costs":
                ok, msg = self.costs.set(req, {int(e.tool) for e in self.backend.read_tool_table()})
            elif act == "drop":
                ok, msg = self.costs.drop(req.get("id"))
            if ok:
                self.runs.version += 1          # (every page that is open asks again)
            return {"ok": ok, "message": msg, "shop": self.shop_dict()}

    def _new_cutter(self, n: int, req: dict) -> tuple[bool, str]:
        """A new one like it is in this number: its minutes start at 0, and the length of the old one is not its length."""
        st = self.backend.poll()
        if n == int(st.tool_in_spindle or 0) and not self._machine_idle(st) and not st.tool_change:
            return False, f"T{n} is cutting: say it when a new one is in"
        try:
            self.costs.swap(n, req, self.facts.wear(self.runs.newest(), self.runs.sim).get(n), next((e.comment for e in self.backend.read_tool_table() if int(e.tool) == n), ""))
            self.facts.begin([n], True, self.runs.last_id(), self.runs.open_run())
        except OSError as e:
            return False, f"Not kept: {e}"
        k = self._tool_lengths(st)
        self.setter.other_cutter(n)
        if n not in k.tools:
            return True, f"T{n} starts at 0"
        k.forget(n)
        self._save_lengths(st)
        return True, f"T{n} starts at 0. Its length has to be set again"

    def _collect_faults(self) -> list[str]:
        """Copy error messages the backend recorded since the last call into the fault history,
        with the time, and into the fault log file on a real machine. Returns the new entries.
        Called every tick and before RESET clears the backend's list, so none is lost."""
        total = int(getattr(self.backend, "_error_total", 0))
        new = total - self._err_seen
        self._err_seen = total
        if new <= 0:
            return []
        recent = self.backend._recent_errors(40)
        stamp = time.strftime("%H:%M:%S")
        lines = [f"{stamp} {m}" for m in recent[-new:]]
        self._faults.extend(lines)
        self._fault_total += len(lines)
        del self._faults[:-FAULT_KEEP]
        if self._fault_log_path is not None:
            try:
                with open(self._fault_log_path, "a", encoding="utf-8") as fh:
                    day = time.strftime("%Y-%m-%d")
                    fh.writelines(f"{day} {ln}\n" for ln in lines)
            except OSError:
                pass                            # the screen still shows them
        return lines

    def _drive_fault(self) -> str:
        """The latest drive fault message in the history, without its time ("" if none)."""
        for ln in reversed(self._faults):
            if DRIVE_FAULT_TEXT in ln:
                return ln.split(" ", 1)[1]
        return ""

    def _jog_watchdog(self, st, now: float | None = None) -> list[int]:
        """Stop continuous jogs whose page stopped saying the button is held. Returns the axes
        stopped. Called from the tick loop with self._lock held."""
        now = time.monotonic() if now is None else now
        with self._jog_lock:
            notes, self._wd_notes = self._wd_notes, []
            if st.estop or not st.machine_on:
                self._jog_hold.clear()      # the machine stopped them already
                late = []
            else:
                late = [a for a, dl in self._jog_hold.items() if now > dl]
                for a in late:
                    self._jog_hold.pop(a, None)
        for a in late:
            try:
                self.backend.jog_stop(a)
            finally:
                notes.append(f"Jog {'XYZ'[a]} stopped: the page stopped holding it (connection lost?)")
        for msg in notes:
            with self.core._lock:
                self.core._log(msg)
                self.core._bump()
            self.core.notify_change()
        return late

    def _go_home_watch(self, st, now: float | None = None) -> bool:
        """Forget a finished GO HOME. Returns True while one still runs. The grace time covers
        the ticks before LinuxCNC reports the queued MDI move as running."""
        if self._going_home is None:
            return False
        now = time.monotonic() if now is None else now
        if st.estop or not st.machine_on or (self._machine_idle(st) and now - self._going_home > GO_HOME_GRACE_S):
            self._going_home = None
            return False
        return True

    def _moving(self, st: MachineState, now: float | None = None) -> bool:
        """Whether an axis moves, or did a moment ago: jogged, homed, by a command or by a program, from here or from anywhere else."""
        now = time.monotonic() if now is None else now
        at = tuple(float(v) for v in st.pos_mach)
        if not self._stood[0]:
            self._stood = (at, -math.inf)
        elif not all(abs(a - b) < 1e-5 for a, b in zip(at, self._stood[0])):
            self._stood = (at, now)
        return bool(now - self._stood[1] < STILL_S or self._jog_hold or self._going_home is not None or getattr(self.backend, "probing", False)
                    or abs(float(st.feed_rate or 0)) > 0.01)

    def wait_state(self, last_seq: int, timeout: float) -> tuple[int, str]:
        with self._cond:
            if self._state_seq == last_seq:
                self._cond.wait(timeout)
            return self._state_seq, self._state_json

    def fresh(self) -> bool:
        """Whether the last state is that of now. It is not while the tick is held up (a long program is loaded) or fails: the machine may do anything meanwhile."""
        return time.monotonic() - self._passed < OLD_S

    def wait_change(self, last_seq: int, timeout: float, had: dict[str, str]) -> tuple[int, str, dict[str, str]]:
        """(number, what is another now than in had, as JSON, all of it): a machine that moves changes a tenth of its state, 30 times a second.
        "fresh" is of this moment: a tick that is held up can't say so itself, and nobody wakes this up for it."""
        end = time.monotonic() + timeout
        with self._cond:
            while (fresh := json.dumps(self.fresh())) == had.get("fresh", fresh) and self._state_seq == last_seq and (left := end - time.monotonic()) > 0:
                self._cond.wait(min(left, 0.25))
            seq, parts = self._state_seq, {**self._state_parts, "fresh": fresh}
        return seq, _joined({k: v for k, v in parts.items() if had.get(k) != v}), parts

    # ------------------------------------------------------------------ state
    def _sim_flags(self, st: MachineState) -> tuple[bool, bool, bool]:
        core = self.core
        with core._lock:
            return (bool(core.is_dry_run_mode(state=st)) or bool(core.gfx_sim_active),
                    bool(core.gfx_sim_active), bool(core.gfx_sim_paused))

    def _current_ngc_line(self, st: MachineState, info: dict | None = None) -> int:
        """1-based G-code line being executed (LIVE) or simulated (TM3), else 0.

        LIVE: LinuxCNC's line runs ahead of the motion (see live_progress.py), so the line comes
        from the machine position on the program's segments, with LinuxCNC's line as the limit."""
        core = self.core
        if core.setup_tm == "TM3" and (core.gfx_sim_active or core.gfx_sim_done) and core.gfx_sim_line > 0:
            return int(core.gfx_sim_line)
        if st.interp_state != "IDLE" or st.paused:
            upper = max(int(getattr(st, "raw_exec_line", 0) or st.exec_line or 0), self.backend.run_from)
            if info is None:
                return upper
            if st.tool_change and int(st.tool_change_number or 0) > 0:
                stop = self._change_now(st, self._program_stops(info))
                self._live.reached(info.get("segments") or [], stop["line"] if stop else 0, info.get("version"))
            line = self._live.update(info.get("segments") or [], st.pos_work, upper,
                                     key=info.get("version"), moving=float(st.feed_rate or 0) > 0.01,
                                     first_line=self.backend.run_from, at_line=int(getattr(st, "motion_line", 0) or 0))
            if st.task_mode == "AUTO" and not self.air.running():          # (a move that was typed in, and a run in the air, cut nothing)
                found = self.turns.found(info)
                at = self.turns.waiting(st, found) if len(found) > 1 else None
                self._cut_to = {"version": int(info.get("version") or 0), **self._live.seg(), "turn": found.index(at) if at else None}
            return line
        self._live.reset()
        return 0

    def _current_source_line(self, st: MachineState, info: dict, ngc_line: int | None = None) -> int:
        """1-based line of the program source (ConvoMill or G-code) being executed or simulated."""
        if ngc_line is None:
            ngc_line = self._current_ngc_line(st)
        if not ngc_line:
            return 0
        if info.get("is_dp"):
            return int((info.get("source_map") or {}).get(ngc_line, 0))
        return ngc_line

    def state_dict(self, st: MachineState) -> dict:
        in_sim, sim_active, sim_held = self._sim_flags(st)
        label, key = machine_state_label(st, in_sim=in_sim, sim_active=sim_active, sim_held=sim_held)
        # a tool change waiting in SIMULATE gets the live hint (INSERT Tn, CYCLE START), as the banner does
        _acts, hint = next_required_actions(st, dry_run=in_sim and not st.tool_change,
                                            dry_run_active=sim_active, dry_run_paused=sim_held)
        info = self.backend.program_info()
        self.before.see(st, info.get("version"))
        core = self.core
        ngc_line = self._current_ngc_line(st, info)
        lengths = self._lengths_state(st, info)
        live_run = (not in_sim) and (st.interp_state != "IDLE" or st.paused) and bool(info.get("segments"))
        sim_pos = list(core.gfx_sim_pos) if (sim_active or core.gfx_sim_done) and core.gfx_sim_pos else None
        r4 = lambda v: [round(float(x), 4) for x in v]  # noqa: E731
        if st.tool_change and not self.backend.tool_change_here:
            hint = f"TOOL CHANGE • {f'INSERT T{int(st.tool_change_number)}' if st.tool_change_number else 'REMOVE TOOL'}, THEN CONTINUE OR OK IN LINUXCNC'S OWN WINDOW"
        if key == "unhomed" and self._is_real(st):
            # no switches, no encoder batteries: the axes are jogged to their marks, then HOME
            label = "NOT REFERENCED"
            hint = "NOT REFERENCED • NO TRAVEL LIMITS • JOG SLOWLY TO THE MARKS, THEN HOME"
        return {
            "banner": label,
            "state": key,
            "hint": hint,
            "estop": st.estop,
            "machine_on": st.machine_on,
            "homed": list(st.homed),
            "all_homed": st.all_homed,
            "home_moves": bool(self.home_switches()),
            "interp": st.interp_state,
            "by_hand": st.task_mode == "MDI",       # a move typed in, no program
            # for a page that has to know that nothing moves: a machine that is not known to be pretended is real
            "real": self.hardware.there(),
            "moving": self._moving(st),
            "fresh": True,                          # (the stream says when it is not: wait_change())
            "coolant": bool(st.coolant_flood or st.coolant_mist),
            "paused": st.paused,
            "tool_change": st.tool_change,
            "tool_change_number": st.tool_change_number,
            "change_there": bool(st.tool_change and not in_sim and not self.backend.tool_change_here),      # only LinuxCNC's own window can say that the tool is in
            "lengths": lengths,
            "turns": self.turns.state(st, info),          # a program for a whole part: its holdings, and which one it waits for
            "probe": self.probe.state(st),
            "setter": self.setter.state(st),
            "inspect": self.inspect.state(st),
            "air": self.air.state(st),
            "check": self.check.state(),
            "program_file": st.program_file,
            "prog_version": int(info.get("version") or 0),
            "kept_back": self._kept_back(),
            "line": self._current_source_line(st, info, ngc_line),
            "ngc_line": ngc_line,
            # LIVE run: the program segment being cut (index into /api/program segments) and the
            # fraction done, from the machine position; the solid view cuts up to here
            "live_seg": self._live.seg() if live_run else None,
            # the last run of this program ended before its end: so far it came, as live_seg, also for a page that is loaded later. turn: it waited for this holding, and the piece
            # was not turned over yet. None: it came to its end, or there was none that is known of
            "cut_to": self._cut_to if self._cut_to and info.get("segments") and not live_run and self._cut_to["version"] == int(info.get("version") or 0) and not self.runs.finished else None,
            "run_over": self._run_over,             # had the last run come to its end when it was last seen? LinuxCNC stands still a moment before it says that the E-stop was pressed
            "pos_work": r4(st.pos_work),
            "pos_mach": r4(st.pos_mach),
            "machine_metric": bool(getattr(self.backend, "ini_is_metric", False)),       # what the two above are in
            "dtg": r4(st.dtg),
            "feed_rate": round(float(st.feed_rate), 2),
            "feed_override": int(st.feed_override),
            "spindle_override": int(st.spindle_override),
            "rapid_override": int(st.rapid_override),
            "spindle_rpm": round(float(st.spindle_rpm)),
            "spindle_dir": st.spindle_dir,
            "tool": int(st.tool_in_spindle),
            "wcs": ("G54", "G55", "G56", "G57", "G58", "G59", "G59.1", "G59.2", "G59.3")[max(0, min(8, st.g5x_index - 1))],
            "units": st.program_units,
            "errors": list(st.errors)[-5:],
            # with times, kept over RESET; fault_count only grows, so the page can tell a new one
            "faults": self._faults[-5:],
            "fault_count": self._fault_total,
            "notice": str(core.notice or ""),
            "sim": {"on": in_sim, "active": sim_active, "held": sim_held, "done": bool(core.gfx_sim_done),
                    # finer than the readout: at 0.1 % the tool moves 0.0001 in at a time
                    "pos": [round(float(x), 7) for x in sim_pos] if sim_pos else None,
                    "speed": core.dry_run_speed_pct,
                    "seg_idx": int(core.gfx_sim_seg_idx),
                    "seg_t": round(float(core.gfx_sim_seg_t), 8),
                    "run_id": int(core.gfx_sim_run_id),
                    # where the run is and the whole program, in seconds at 100 % (the TIME bar)
                    **dict(zip(("t_at", "t_total"), (round(v, 2) for v in (core.dry_run_timeline() if in_sim else (0.0, 0.0)))))},
            "test_mode": core.setup_tm,
            "prog_inhibit": core.setup_pi,
            "optional_stop": bool(st.optional_stop),
            "block_delete": bool(st.block_delete),
            "single_block": bool(core.single_block),
            "backend": st.backend_name,
            "edit_version": self.edit_version(),
            "pending_load": self._pending_load,
            "tools_version": self.tools_version(),
            "table_version": self.tools_version(table_only=True),
            "pending_tool_reload": self._pending_tool_reload,
            "ai_state": (self._ai_svc.state if self._ai_svc is not None else "IDLE"),
            "ai_version": self._ai_rev,
            "cad_version": self._cad_rev,
            "classic_version": core.screen_version,
            "runs_version": self.runs.version,
            "jobs_version": self.jobs.version,
            "history_version": self.states.version,
            "photos_version": self.photos.version,
            "call": self.alerts.call,               # somebody is needed: {n, kind, text, at}, or None
        }

    _moves_lock = threading.Lock()
    _moves_kept = None

    def program_moves(self) -> tuple[int, dict]:
        """The loaded program's moves as program_dict() has them, and its version: seconds of work for a long one, so asked for without the console's lock."""
        with self._moves_lock:       # every open page asks at the same moment: those that come second get what the first one still holds
            info = self.backend.program_info()
            of = (int(info.get("version") or 0), id(info.get("segments")))
            made = self._moves_kept() if self._moves_kept else None
            if made is None or made.of != of:
                gcode = str(info.get("gcode") or "")
                with many_objects():
                    made = _Moves(_segments_result(info.get("segments") or [], changes=tool_changes(gcode), gcode=gcode, max_ips=max_linear_ips(getattr(self.backend, "ini_path", None))))
                made.of, made.box, made["segments"] = of, cut_box(made["segments"]), long_work.Many(made["segments"])
                _telling_lines(gcode)           # (asked for with the lock held: known by then)
                made.stops = [list(q) for q in stops_of(gcode)]          # (where it waits for somebody, as the calls have it: [line, "clamps" | "turn" | "stop", only with M1 on])
                self._moves_kept = weakref.ref(made)
        return of[0], made

    def program_dict(self, moves: tuple[int, dict] | None = None) -> dict:
        """moves: program_moves(), asked for before; they are worked out here when the program is another one by now."""
        info = self.backend.program_info()
        lines = [str(x) for x in (info.get("lines") or [])]
        gcode = str(info.get("gcode") or "")
        changes = tool_changes(gcode)
        pv = moves[1] if moves and moves[0] == int(info.get("version") or 0) else self.program_moves()[1]
        segs = pv["segments"]
        # Decode each ConvoMill event line ("N5(3)X2.Y1.5...") into its event name and labelled words
        events = {}
        if info.get("is_dp"):
            snap = self.core.program_blocks_snapshot()
            snap_blocks = snap.get("blocks", [])
            contexts = self._compute_program_contexts(snap_blocks, initial_units=snap.get("units") or self._units())
            by_text = {b["line"].strip().rstrip("$").upper(): b for b in snap_blocks}
            # the core may write an event's words in its own order (circle mill, ...), so a line
            # whose text differs is matched by its N number instead
            by_seq: dict[str, dict] = {}
            for b in snap_blocks:
                by_seq.setdefault(str(b["seq"]).lstrip("0") or "0", b)
            for ln_no, text in enumerate(lines, start=1):
                blk = by_text.get(text.strip().rstrip("$").upper())
                if not blk:
                    m = re.match(r"\s*N0*(\d+(?:\.\d+)?)\s*\(", text, re.I)
                    blk = by_seq.get(m.group(1)) if m else None
                if not blk:
                    continue
                b_idx = int(blk["index"])
                pre_ctx, _post_ctx, geom_issues = contexts[b_idx]
                spec = AUTH_EVENT_BY_ID.get(blk["event_id"])
                cyc = _x_cycle_for_fields(blk["fields"]) if blk["event_id"] == "X" else None
                if cyc is not None:
                    labels = {f.letter: f.label.upper() for f in cyc.fields}
                    title = f"X{cyc.g} {cyc.name}"
                else:
                    labels = {f.letter: f.desc for f in spec.fields} if spec else {}
                    title = spec.screen_title if spec else f"EVENT {blk['event_id']}"
                ev_item = {
                    "seq": blk["seq"], "event": blk["event_id"],
                    "title": title,
                    "words": [[k, labels.get(k, ""), v] for k, v in blk["fields"].items()],
                    "ctx": pre_ctx,
                    "geometry_issues": geom_issues,
                }
                if blk["event_id"] == "X":
                    ev_item["cycle_g"] = cyc.g if cyc is not None else None
                    ev_item["cycle_name"] = cyc.name if cyc is not None else None
                    ev_item["cycle_label"] = f"X{cyc.g} {cyc.name}" if cyc is not None else None
                events[ln_no] = ev_item
        dp_to_ngc: dict[int, list[int]] = {}
        for ngc_ln, dp_ln in (info.get("source_map") or {}).items():
            dp_to_ngc.setdefault(int(dp_ln), []).append(int(ngc_ln))
        table = self._tool_table()
        tool_profiles = self._infer_profiles_for_gcode(gcode)
        used = {t for _, t in changes}
        margin = max([table.get(t, 0.0) for t in used] or [0.0]) / 2
        sidecar = self.backend.find_cad_sidecar_for_title(self._file_title(info))
        if sidecar is None and self._ai_cad_preview:
            pv_name = Path(str(self._ai_cad_preview.get("name") or "")).stem.lower()
            cur_stem = Path(str(info.get("title") or "")).stem.lower()
            if not pv_name or not cur_stem or pv_name == cur_stem:
                sidecar = self._ai_cad_preview
        workpiece = workpiece_for(sidecar, segs, margin, getattr(pv, "box", None))
        bounds = pv["bounds"]
        if workpiece and bounds:                 # fit the view to the part as well as the path
            bounds = {"min": [min(a, b) for a, b in zip(bounds["min"], workpiece["min"])],
                      "max": [max(a, b) for a, b in zip(bounds["max"], workpiece["max"])]}
        return {
            "title": info.get("title") or "",
            "file": self._file_title(info),
            "stops": getattr(pv, "stops", []),
            "dp_to_ngc": dp_to_ngc,
            "tool_changes": changes,
            "origin": self._loaded_origin(),
            "by_hand": self._loaded_by_hand(info, self._loaded_sidecar()),
            "units": units_at_first_move(gcode),
            "tool_table": table,
            "tool_profiles": tool_profiles,
            "workpiece": workpiece,
            "is_dp": bool(info.get("is_dp")),
            "unsaved": self._not_in_a_file(info),
            "lines": lines,
            "args": self._loaded_args() if info.get("is_dp") else "",
            "events": events,
            "gcode": gcode,
            "version": int(info.get("version") or 0),
            "result": {"segments": segs, "bounds": bounds},
        }

    @staticmethod
    def _loaded_by_hand(info: dict, sidecar) -> bool:
        """Is the loaded program another one than was made for its part? Then what its plan says of the cut may not be true any more."""
        mark, is_dp = (sidecar or {}).get("made_text"), bool(info.get("is_dp"))
        text = str(info.get("source_text") or "")
        return bool(mark and text.strip()) and program_mark(text, is_dp) != mark

    def _loaded_args(self) -> str:
        """What the loaded program is read with and does not say itself, as its .args file has it."""
        with self.core._lock:
            units, extra = self.core._loaded_units, self.core._loaded_extra_offsets or {}
        return " ".join([f"--units {units}", *(f"--offset E{n}={','.join(f'{v:g}' for v in xyz)}" for n, xyz in sorted(extra.items()))])

    def _units(self) -> str:
        return "mm" if str(self.backend.poll().program_units or "inch").lower().startswith("mm") else "inch"

    def _tool_table(self) -> dict:
        """{tool: diameter in inches} from the machine's tool table (for drawing the cutter at true size)."""
        try:
            return {int(t): float(d) for t, d in self.backend._tool_diameter_map().items()}
        except Exception:
            return {}

    def _base_tool_profiles(self) -> dict[int, dict]:
        out: dict[int, dict] = {}
        try:
            entries = self.backend.read_tool_table()
        except Exception:
            return out
        for e in entries:
            t = int(e.tool)
            if t > 0:
                out[t] = parse_tool_profile(str(e.comment or ""), float(e.diameter or 0.0))
                if out[t].get("shape") == "tslot" and re.search(r"thread\s*-?\s*mill", str(e.comment or ""), re.I):
                    out[t]["from"] = "thread"          # its shape is a T-slot cutter's, and it cuts no ledge
        return out

    def _infer_profiles_for_gcode(self, gcode: str, *, only_tool: int | None = None) -> dict[str, dict]:
        ini_mm = bool(getattr(self.backend, "ini_is_metric", False))
        base = self._base_tool_profiles()
        if only_tool is not None:
            t = int(only_tool)
            base = {t: base[t]} if t > 0 and t in base else {}
        return infer_gcode_tool_profiles(gcode, base, ini_is_metric=ini_mm)

    def _tool_dia_in_units(self, tool_num: int, units: str, table: dict[int, float] | None = None) -> float:
        if tool_num <= 0:
            return 0.0
        tbl = table if table is not None else self._tool_table()
        raw = float(tbl.get(int(tool_num), 0.0))
        if raw <= 0.0:
            return 0.0
        return raw * 25.4 if units == "mm" else raw

    def _starter_tool(self) -> int:
        try:
            entries = sorted(self.backend.read_tool_table(), key=lambda e: int(e.tool))
        except Exception:
            return 1
        for e in entries:
            if int(e.tool) > 0 and float(e.diameter) > 0:
                return int(e.tool)
        for e in entries:
            if int(e.tool) > 0:
                return int(e.tool)
        return 1

    def _compute_program_contexts(
        self, blocks: list[dict], *, initial_units: str = "inch", table: dict[int, float] | None = None
    ) -> list[tuple[dict, dict, list[str]]]:
        """Compute reaching modal state (before, after) and geometry issues for each block."""
        tbl = table if table is not None else self._tool_table()
        ini_mm = bool(getattr(self.backend, "ini_is_metric", False))
        tool = 0
        rpm = 0.0
        feed = 0.0
        units = "mm" if str(initial_units or "inch").lower().startswith("mm") else "inch"

        def _snap(t: int, r: float, f: float, u: str) -> dict:
            dia = self._tool_dia_in_units(t, u, tbl) if t > 0 else 0.0
            return {
                "tool": int(t),
                "tool_dia": round(float(dia), 6) if dia > 0 else 0.0,
                "rpm": _clean_num_ctx(r) if r > 0 else 0,
                "feed": _clean_num_ctx(f) if f > 0 else 0,
                "units": u,
            }

        del ini_mm
        out: list[tuple[dict, dict, list[str]]] = []
        for b in blocks:
            eid = str(b.get("event_id", "") or "").strip().upper()
            fields = b.get("fields") or {}
            pre_ctx = _snap(tool, rpm, feed, units)

            geom_issues: list[str] = []
            if eid == "X":
                cyc = _x_cycle_for_fields(fields)
                if cyc is not None:
                    geom_issues.extend(
                        ext_cycles.validate_cycle_geometry(cyc.g, fields, pre_ctx["tool_dia"], units=units)
                    )
                    if pre_ctx["tool"] <= 0:
                        geom_issues.append("no tool selected before this block — cut fit unknown")
                    f_val = _parse_dp_float(fields.get("F"))
                    if pre_ctx["feed"] <= 0 and not (f_val is not None and f_val > 0):
                        geom_issues.append("no active feedrate — F required")

            # Advance modal state after this block
            if eid == "S":
                p_u = _parse_dp_float(fields.get("P"))
                if p_u is not None and int(round(p_u)) in (0, 1):
                    new_u = "mm" if int(round(p_u)) == 1 else "inch"
                    if new_u != units:
                        scale = 25.4 if new_u == "mm" else (1.0 / 25.4)
                        if feed > 0:
                            feed *= scale
                        units = new_u
            elif eid == "9":
                if "T" in fields:
                    t_num = _parse_dp_tool_num(fields.get("T"))
                    if t_num is not None:
                        tool = t_num
                if "S" in fields:
                    s_val = _parse_dp_float(fields.get("S"))
                    if s_val is not None and s_val >= 0:
                        rpm = s_val
                if "F" in fields:
                    f_val = _parse_dp_float(fields.get("F"))
                    if f_val is not None and f_val > 0:
                        feed = f_val
            elif eid in ("0", "1", "2", "3", "4", "5", "8"):
                if "T" in fields:
                    t_num = _parse_dp_tool_num(fields.get("T"))
                    if t_num is not None:
                        tool = t_num
                if "S" in fields:
                    s_val = _parse_dp_float(fields.get("S"))
                    if s_val is not None and s_val >= 0:
                        rpm = s_val
                if "F" in fields:
                    f_val = _parse_dp_float(fields.get("F"))
                    if f_val is not None and f_val > 0:
                        feed = f_val
            elif eid in ("C", "P", "X"):
                if "F" in fields:
                    f_val = _parse_dp_float(fields.get("F"))
                    if f_val is not None and f_val > 0:
                        feed = f_val
            elif eid == "E":
                raw_e = re.sub(r"\([^)]*\)", " ", str(fields.get("E") or "")).split(";", 1)[0].upper()
                if re.search(r"\bG0*(?:21|71)(?!\d)", raw_e):
                    if units != "mm":
                        if feed > 0:
                            feed *= 25.4
                        units = "mm"
                elif re.search(r"\bG0*(?:20|70)(?!\d)", raw_e):
                    if units != "inch":
                        if feed > 0:
                            feed /= 25.4
                        units = "inch"
                m_t = re.search(r"\bT\s*(\d+)", raw_e)
                if m_t:
                    tool = int(m_t.group(1))
                m_s = re.search(r"\bS\s*(\d+(?:\.\d*)?|\.\d+)", raw_e)
                if m_s:
                    rpm = float(m_s.group(1))
                m_f = re.search(r"\bF\s*(\d+(?:\.\d*)?|\.\d+)", raw_e)
                if m_f and float(m_f.group(1)) > 0:
                    feed = float(m_f.group(1))

            post_ctx = _snap(tool, rpm, feed, units)
            out.append((pre_ctx, post_ctx, geom_issues))
        return out

    def set_workpiece(self, req: dict) -> dict:
        """Save (or clear) the stock block of a program in its .cad.json, next to the program in
        the catalog folder. Values are in "units" (mm or inch; without it, the program's), world
        coordinates; /api/program and the previews give the block back in inches. "name" picks a catalog
        file (the one the CATALOG page shows); without it, the loaded program. With "name" the
        answer also carries that file's refreshed preview."""
        with self._lock:
            name = str(req.get("name") or "")
            if name:
                cat = self._catalog_path(name)
                if cat is None:
                    return {"ok": False, "message": f"{name} is not in the library"}
                stem = cat.stem
                units = str(self.catalog_preview(name).get("units") or "inch")
                path = cat.with_name(f"{stem}.cad.json")
            else:
                info = self.backend.program_info()
                title = self._file_title(info)
                stem = Path(title).stem
                if not stem:
                    return {"ok": False, "message": "No program loaded"}
                units = self._units()
                existing = self.backend.find_cad_sidecar_for_title(title)
                path = Path(existing["sidecar_path"]) if existing and existing.get("sidecar_path") else Path(self.backend.program_dir) / f"{stem}.cad.json"
            raw = {}
            if path.is_file():
                try:
                    raw = json.loads(path.read_text(encoding="utf-8"))
                except Exception:
                    raw = {}
            if req.get("clear"):
                raw.pop("stock_bbox", None)
                raw.pop("stock", None)
                if not raw.get("edges") and not raw.get("part_script"):
                    if path.is_file():
                        path.unlink()
                    return self._workpiece_saved(name, "Workpiece cleared (estimated from the toolpath)")
            else:
                try:
                    lo = [float(v) for v in req["min"]][:3]
                    hi = [float(v) for v in req["max"]][:3]
                except (KeyError, TypeError, ValueError):
                    return {"ok": False, "message": "Give min and max as three numbers each"}
                if len(lo) != 3 or len(hi) != 3 or any(b <= a for a, b in zip(lo, hi)):
                    return {"ok": False, "message": "Each max must be larger than its min"}
                if req.get("units") in ("mm", "inch"):
                    units = req["units"]
                k = 1.0
                if raw.get("units") and raw.get("units") != units:
                    k = 25.4 if raw["units"] == "mm" else 1 / 25.4
                raw.setdefault("schema_version", 1)
                raw.setdefault("name", stem)
                raw.setdefault("units", units)
                raw.setdefault("origin", "corner")
                raw["stock_bbox"] = {a: [round(lo[i] * k, 4), round(hi[i] * k, 4)] for i, a in enumerate("xyz")}
                raw["stock"] = {a: round((hi[i] - lo[i]) * k, 4) for i, a in enumerate("xyz")}
                if isinstance(req.get("material"), str) and req["material"].strip():
                    raw["material"] = req["material"].strip()[:60]
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(raw, indent=1), encoding="utf-8")
            return self._workpiece_saved(name, f"Workpiece saved in {path.name}")

    # ------------------------------------------------------------------ the finished part (PART page)
    # The build123d script of the part a program makes, kept in the program's .cad.json. It is only
    # text here: the page runs it, in the browser.
    PART_MAX = 200_000
    DRAWN_MAX = 1_500_000         # of a script that the page wrote from a drawing: a logo with hundreds of letters has all their outlines in it
    STEP_MAX = 30_000_000

    def _file_title(self, info: dict) -> str:
        """The loaded program's catalog file. An edit or CYCLE START loads the program again under the
        control's 8-character name (bearing_seal_housing.dp turns into BEARING_.DP): it is still the
        file it was opened from, with that file's workpiece and part, until it is saved under that name."""
        title = str(info.get("title") or "")
        short = Path(self._opened_file).stem.upper()[:8]
        if self._opened_file and title.upper() == f"{short}.DP" and not any(p.stem.upper() == short for p in self.backend.list_catalog()):
            return self._opened_file
        return title

    def _part_path(self) -> tuple[str, Path | None]:
        title = self._file_title(self.backend.program_info())
        stem = Path(title).stem
        if not stem:
            return "", None
        existing = self.backend.find_cad_sidecar_for_title(title)
        if existing and existing.get("sidecar_path"):
            return title, Path(existing["sidecar_path"])
        return title, Path(self.backend.program_dir) / f"{stem}.cad.json"

    def part_dict(self) -> dict:
        title, path = self._part_path()
        raw = {}
        if path is not None and path.is_file():
            try:
                raw = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                raw = {}
        kind, file_name, file = drawing_of(raw, path) or ("", "", None)
        st = file.stat() if file is not None else None
        drawn = {"name": file_name, "size": st.st_size, "stamp": f"{st.st_mtime_ns}-{st.st_size}"} if st else None
        return {"title": title, "units": self._units(), "script": part_script(raw),
                "keeps": self.states.on,               # (what is made in its place is not lost: page/part/next_sizes.js)
                "notes": self._notes(raw), "cuts": raw.get("part_cuts") if isinstance(raw.get("part_cuts"), dict) else None,
                **{k: drawn if k == kind else None for k in DRAWINGS},
                "setup": str(raw.get("part_setup") or ""),
                "small": small_mark(raw, script) if (script := part_script(raw)).strip() else "",        # which small picture is one of this part (small_pictures.py)
                "with": raw.get("made_with") if isinstance(raw.get("made_with"), dict) else {},
                "cam": tool_levels.job_now(raw["part_cam"], self.levels.library.taken) if isinstance(raw.get("part_cam"), dict) else {},
                "material": str(raw.get("material") or ""),            # as somebody named it
                "drawing": part_drawing.kept(raw),            # what was changed on its drawing
                "left": design_origin(raw, path)["left"],              # the second side of a piece whose first one leaves metal on
                # the assistant's list of features, as long as it is what the part is made from (part_sizes.js)
                "spec": self._plain_spec(raw),
                "max_rpm": self._max_rpm(), "spindle": self.spindle(), "machine": self._machine()}

    def state_core(self, side: bytes) -> dict:
        """What a page compares two states by (page/library/history_words.js), out of a .cad.json"""
        try:
            raw = json.loads(side or b"{}")
        except ValueError:
            raw = {}
        raw = raw if isinstance(raw, dict) else {}
        cuts = raw.get("part_cuts") if isinstance(raw.get("part_cuts"), dict) else {}
        return {"script": part_script(raw), "setup": str(raw.get("part_setup") or ""), "spec": raw.get("part_spec") if isinstance(raw.get("part_spec"), dict) else None,
                "cam": raw.get("part_cam") if isinstance(raw.get("part_cam"), dict) else {}, "cuts": cuts.get("cuts") if isinstance(cuts.get("cuts"), list) else [], "with": raw.get("made_with") or {},
                "holdings": len(cuts["whole"].get("holdings") or []) if isinstance(cuts.get("whole"), dict) else 0, "notes": self._notes(raw), "material": str(raw.get("material") or ""), "units": str(raw.get("units") or ""), "block": raw.get("stock_bbox")}

    @staticmethod
    def _notes(raw: dict) -> list[str]:
        """What was said when the program was made from its part."""
        return [str(x)[:400] for x in raw["part_notes"]][:10] if isinstance(raw.get("part_notes"), list) else []

    def _plain_spec(self, raw: dict) -> dict | None:
        """The list of features the part is made from, each word as part_features.FORMAT has it. None: there is none, it is
        an old one that can't be made any more, or the part maker is not here."""
        spec = raw.get("part_spec")
        if not isinstance(spec, dict) or str(raw.get("part_script") or "").strip() or not self._part_maker():
            return None
        try:
            from cad_cam_engine import normalize_part_spec  # noqa: E402
            import part_features  # noqa: E402
            norm = normalize_part_spec(spec)
            return {**norm, "features": part_features.plain(part_features.read(norm, list(self.backend.read_tool_table())))}
        except Exception:  # noqa: BLE001 (whatever is wrong with an old list: it is not offered)
            return None

    @staticmethod
    def _part_maker() -> bool:
        """Whether what the assistant makes parts with is installed (not in the online copy)"""
        try:
            return bool(importlib.util.find_spec("voice_assistant") and importlib.util.find_spec("cad_cam_engine") and importlib.util.find_spec("requests"))
        except (ImportError, ValueError):
            return False

    def _max_rpm(self) -> int:
        """The spindle's top speed: as said on the Tools page, and no more than the machine's INI lets it turn; 0: not given."""
        own, least = self._spindle(self._shop("spindle")), rpm_limit(self.backend.ini_path)
        return int(min((v for v in ((own or {}).get("top"), least) if v), default=0))

    @staticmethod
    def _spindle(raw) -> dict | None:
        """{hp, full, low} as numbers a spindle can have (cleanSpindle() in planner/part_cam.js), and top, its top speed, when that was said;
        assumed: only that was, and the motor is the usual one. None: they are not"""
        try:
            hp, full, low, top = float(raw["hp"]), float(raw["full"]), float(raw.get("low") or 0), float(raw.get("top") or 0)
        except (KeyError, TypeError, ValueError, AttributeError):
            return None
        if not (0.05 <= hp <= 200 and 20 <= full <= 100000 and 0 <= low < full and (top == 0 or 20 <= top <= 100000)):
            return None
        return {"hp": hp, "full": full, "low": low, **({"top": top} if top else {}), **({"assumed": True} if raw.get("assumed") is True else {})}

    def spindle(self) -> dict | None:
        """What the spindle can do: as said on the Tools page, else by the machine's INI ([SPINDLE_0] MOTOR_HP: the motor's plate,
        MOTOR_HP_RPM: the spindle speed at which it gives that, LOW_GEAR_RPM: the top of the low gear); None: nobody has said."""
        own = self._spindle(self._shop("spindle"))
        if own:
            return own
        try:
            text = Path(self.backend.ini_path).read_text(encoding="utf-8", errors="replace")
        except (OSError, TypeError):
            return None
        section = re.search(r"^\[SPINDLE_0\](.*?)(?=^\[|\Z)", text, re.M | re.S)
        found = dict(re.findall(r"^\s*(MOTOR_HP|MOTOR_HP_RPM|LOW_GEAR_RPM)\s*=\s*([\d.]+)", section[1] if section else "", re.M))
        pretend = self.backend.poll().backend_name == "mock"         # (its INI is that of the practice machine, which nobody has in his shop)
        return self._spindle({"hp": found.get("MOTOR_HP"), "full": found.get("MOTOR_HP_RPM"), "low": found.get("LOW_GEAR_RPM"), **({"assumed": True} if pretend else {})})

    def machine(self) -> dict | None:
        """How fast the machine moves, by its INI ([TRAJ] MAX_LINEAR_VELOCITY and MAX_LINEAR_ACCELERATION, in its LINEAR_UNITS): {rapid:
        inches a minute, accel: inches a second each second} (cleanMachine() in planner/speeds-and-feeds/machine_time.js); None: not given."""
        try:
            text = Path(self.backend.ini_path).read_text(encoding="utf-8", errors="replace")
        except (OSError, TypeError):
            return None
        section = re.search(r"^\[TRAJ\](.*?)(?=^\[|\Z)", text, re.M | re.S)
        said = dict(re.findall(r"^\s*(MAX_LINEAR_VELOCITY|MAX_LINEAR_ACCELERATION|LINEAR_UNITS)\s*=\s*([\w.]+)", section[1] if section else "", re.M))
        k = 1 / 25.4 if said.get("LINEAR_UNITS", "inch").lower() in ("mm", "metric") else 1.0
        try:
            rapid, accel = round(float(said["MAX_LINEAR_VELOCITY"]) * 60 * k, 3), round(float(said["MAX_LINEAR_ACCELERATION"]) * k, 4)
        except (KeyError, ValueError):
            return None
        return {"rapid": rapid, "accel": accel} if 5 <= rapid <= 5000 and 0.1 <= accel <= 2000 else None

    def change_minutes(self) -> float:
        """How long a tool change takes, as somebody said on the Tools page; without that by hand, about 2 minutes."""
        said = self._shop("change")
        return float(said) if isinstance(said, (int, float)) and not isinstance(said, bool) and 0 <= said <= 30 else 2.0

    def _machine(self) -> dict:
        mine, force = self._shop("mine"), self._shop("force")
        hard = isinstance(force, (int, float)) and not isinstance(force, bool) and 0.3 <= force <= 2 and force != 1       # (how hard it may cut)
        return {**(self.machine() or {}), "change": self.change_minutes(), **({"force": float(force)} if hard else {}), **({"kind": "dp"} if self._shop("kind") == "dp" else {}), **({"taps": self._shop("taps")} if isinstance(self._shop("taps"), bool) else {}), **({"against": True} if self._shop("against") is True else {}), **({"coolant": self._shop("coolant")} if self._shop("coolant") in ("mist", "none") else {}), **({"mine": mine} if isinstance(mine, dict) and mine else {}), **({"vise": vise} if isinstance(vise := clean_vise(self._shop("vise")), dict) else {}), **({"holders": held} if (held := clean_holders(self._shop("holders"))) else {}), **self.levels.machine()}

    def _loaded_origin(self) -> dict:
        _title, path = self._part_path()
        try:
            raw = json.loads(path.read_text(encoding="utf-8")) if path is not None else {}
        except (OSError, ValueError):
            raw = {}
        raw = raw if isinstance(raw, dict) else {}
        out = design_origin(raw, path)
        if out["other_side"]:       # its first side may be another part by now
            out["stale"] = not self._of_same_part(out["based"], raw)
        return out

    @staticmethod
    def _piece_mark(raw: dict, program: Path | None = None) -> str:
        """What a second side depends on in its first one: the part, the block it is cut from, the side, the material.
        program: its file, when it leaves metal on: then every cut of it counts."""
        cam = raw.get("part_cam") if isinstance(raw.get("part_cam"), dict) else {}
        what = [str(raw.get("part_script") or assistant_script(raw)).rstrip(), raw.get("stock_bbox"), raw.get("units"), raw.get("part_setup") or "",
                str(raw.get("material") or "").lower(), cam.get("material") or ""]
        # a cut that was left out by hand leaves metal that the second side was planned without
        out = sorted(k for k, v in cam["over"].items() if isinstance(v, dict) and v.get("skip") is True) if isinstance(cam.get("over"), dict) else []
        if out:
            what.append(out)
        if program is not None:
            what.append(program_mark(program.read_text(encoding="utf-8", errors="replace"), program.suffix.lower() == ".dp") if program.is_file() else "")
        return hashlib.sha256(json.dumps(what, sort_keys=True).encode("utf-8")).hexdigest()

    def _of_same_part(self, stem: str, side: dict) -> bool:
        """Whether the program of this name is still the first side that this second one was made for."""
        p = next((q for q in self.backend.list_catalog() if q.stem.lower() == stem.lower()), None)
        try:
            raw = json.loads(p.with_name(f"{p.stem}.cad.json").read_text(encoding="utf-8")) if p else {}
        except (OSError, ValueError):
            raw = {}
        first = str(raw.get("part_script") or assistant_script(raw)).rstrip() if isinstance(raw, dict) else ""
        made = side.get("made_from") if isinstance(side.get("made_from"), dict) else {}
        # (one that was planned for the piece as those before it left it counts on every cut of theirs)
        after = made.get("after") if isinstance(made.get("after"), dict) else {}
        return bool(first) and str(side.get("part_script") or "").startswith(first) and made.get("piece") == self._piece_mark(raw, p if made.get("left") is True else None) \
            and all(self._cuts_mark(name) == mark for name, mark in after.items())

    def _cuts_mark(self, stem: str) -> str:
        """What a program of the catalog cuts; "" when it is not there."""
        p = next((q for q in self.backend.list_catalog() if q.stem.lower() == str(stem).lower()), None)
        try:
            return program_mark(p.read_text(encoding="utf-8", errors="replace"), p.suffix.lower() == ".dp") if p else ""
        except OSError:
            return ""

    @staticmethod
    def _out_of_plate(raw) -> bool:
        """Whether a program cuts several parts out of one plate (planner/several-parts/part_copies.js)."""
        cam = raw.get("part_cam") if isinstance(raw, dict) else None
        many = cam.get("copies") if isinstance(cam, dict) else None
        return isinstance(many, dict) and many.get("way") == "plate"

    @staticmethod
    def _how_many(raw) -> int:
        """How many parts a program makes in one go"""
        cam = raw.get("part_cam") if isinstance(raw, dict) else None
        n = (cam.get("copies") or {}).get("count") if isinstance(cam, dict) and isinstance(cam.get("copies"), dict) else 1
        return n if isinstance(n, int) and not isinstance(n, bool) and n > 0 else 1

    def part_sides(self) -> dict:
        """The programs for the other sides of the loaded program's part: {"name": the first program's name, "file", "script", "plate": it cuts several out of
        one plate, "many": parts it makes at a time, "there": [{name, file, plate, many, face ("" for one from before faces were kept: the opposite one), setup, script, stale, at: when it was made}]}"""
        title, _path = self._part_path()
        mine = design_origin(self._loaded_sidecar(), None)
        name = mine["based"] if mine["other_side"] else Path(title).stem
        first = next((p for p in self.backend.list_catalog() if p.stem.lower() == name.lower()), None)
        there = []
        for p in self.backend.list_catalog() if name else []:
            o = self._file_origin(p)
            if not o["other_side"] or o["based"].lower() != name.lower():
                continue
            try:
                raw = json.loads(p.with_name(f"{p.stem}.cad.json").read_text(encoding="utf-8"))
                at = p.stat().st_mtime
            except (OSError, ValueError):
                continue
            there.append({"name": p.stem, "file": p.name, "plate": self._out_of_plate(raw), "many": self._how_many(raw), "face": o.get("face", ""), "setup": str(raw.get("part_setup") or ""), "script": str(raw.get("part_script") or ""),
                          "stale": not self._of_same_part(name, raw), "at": at})
        try:
            raw = json.loads(first.with_name(f"{first.stem}.cad.json").read_text(encoding="utf-8")) if first else {}
        except (OSError, ValueError):
            raw = {}
        return {"title": title, "name": first.stem if first else name, "file": first.name if first else "", "plate": self._out_of_plate(raw), "many": self._how_many(raw), "script": part_script(raw) if isinstance(raw, dict) else "", "there": there}

    def part_drawing(self, kind: str) -> bytes | None:
        """The STEP, DXF or SVG file of the loaded program's part."""
        with self._lock:
            _title, path = self._part_path()
            file = drawing_file(path, kind) if path is not None else None
        return file.read_bytes() if file is not None and file.is_file() else None

    def _read_drawing(self, kind: str, sent) -> tuple[bytes | None, str, str]:
        """(the bytes, the file's name, what is wrong) of a request's {"name", "data": base64}"""
        name = re.sub(r"[^\w .()+-]", "_", Path(str((sent or {}).get("name") or f"part.{kind}")).name)[:80] if isinstance(sent, dict) else ""
        try:
            body = base64.b64decode(str(sent["data"]), validate=True)
        except (KeyError, TypeError, ValueError):
            return None, name, f"The {kind.upper()} file did not arrive whole"
        if len(body) > self.STEP_MAX:
            return None, name, f"The {kind.upper()} file is too big: {self.STEP_MAX // 1_000_000} MB at most"
        looks = {"step": lambda: b"ISO-10303-21" in body[:2000], "svg": lambda: re.search(rb"<(?:[\w-]{1,40}:)?svg[\s>]", body[:400_000].replace(b"\0", b"")),
                 "dxf": lambda: re.search(rb"(?im)^[ \t]*0[ \t]*\n+[ \t]*SECTION[ \t]*$", body.removeprefix(b"\xef\xbb\xbf").replace(b"\r", b"\n"))}
        if not looks[kind]():
            return None, name, f"{name} is not a {kind.upper()} file"
        return body, name, ""

    def set_part(self, req: dict) -> dict:
        """Save the loaded program's part script ("script"; empty removes it), the setup the program
        is for ("setup") and the page's choices for making one ("cam"). "title" must be the loaded
        program. "step": {"name", "data"} is a STEP file for the script's step(), kept with the program,
        and "dxf" or "svg" the flat drawing the script was written from; null takes it away, and without the key the one that is there stays.
        "spec" alone: the part's list of features with other sizes; it and its program are made again."""
        if isinstance(req.get("spec"), dict):
            return self._resize(req)
        if req.get("back"):
            return self._go_back(str(req.get("title") or ""))
        with self._lock:
            title, path = self._part_path()
            if path is None and req.get("make") is None:       # a new program needs none loaded
                return {"ok": False, "message": "No program loaded: MAKE PROGRAM makes one, or load one from CATALOG"}
            if str(req.get("title") or "") != title:
                return {"ok": False, "message": f"{title} is loaded now: nothing was saved"}
            if "drawing" in req:
                return self._keep_drawing(path, req["drawing"])
            script = req.get("script")
            if not isinstance(script, str) or len(script) > (self.DRAWN_MAX if script.startswith((FROM_DXF, FROM_SVG, FROM_PLATE)) else self.PART_MAX):
                return {"ok": False, "message": "The part script is not text, or too long"}
            cam = req.get("cam")
            if cam is not None and (not isinstance(cam, dict) or len(json.dumps(cam)) > (100_000 if cam.get("nest") else 20_000)):          # (a plate has a place for each of its parts)
                return {"ok": False, "message": "The choices for the program can't be read"}
            drawn = None               # (kind, bytes, name)
            for kind in DRAWINGS:
                if req.get(kind) is not None:
                    body, name, wrong = self._read_drawing(kind, req[kind])
                    if wrong:
                        return {"ok": False, "message": wrong}
                    drawn = (kind, body, name)
            if req.get("make") is not None:
                if drawn is None and path is not None:       # the part of the loaded program made another way: its drawing goes along
                    now = self.part_dict()
                    kind = "dxf" if script.startswith(FROM_DXF) else "svg" if script.startswith(FROM_SVG) else ("step" if '"step":[' in script else "") if script.startswith(FROM_PLATE) else "step" if re.search(r"\bstep\s*\(", script) else ""        # (a drawing can be called step (1).dxf)
                    if kind and now[kind]:
                        drawn = (kind, drawing_file(path, kind).read_bytes(), now[kind]["name"])
                notes = req.get("notes") if isinstance(req.get("notes"), list) else []
                cuts = req.get("cuts") if isinstance(req.get("cuts"), dict) and len(json.dumps(req["cuts"])) <= 400_000 else None
                return self._make_from_part(req["make"], script, str(req.get("setup") or "")[:80], cam or {}, drawn, [str(x)[:400] for x in notes[:10]], cuts)
            raw = {}
            if path.is_file():
                try:
                    raw = json.loads(path.read_text(encoding="utf-8"))
                except ValueError:
                    return {"ok": False, "message": f"{path.name} can't be read, so it was left alone"}
            if script.strip():
                raw.setdefault("schema_version", 1)
                raw.setdefault("name", Path(title).stem)
                raw.setdefault("units", self._units())
                raw["part_script"] = script
                raw["part_setup"] = str(req.get("setup") or "")[:80]
                if cam is not None:
                    raw["part_cam"] = cam
                if any(kind in req for kind in DRAWINGS):
                    self._note_drawing(raw, drawn)
            else:
                drawn = None
                for key in ("part_script", "part_setup", "part_cam", "part_drawing"):
                    raw.pop(key, None)
                self._note_drawing(raw, None)
            path.parent.mkdir(parents=True, exist_ok=True)
            self._put_drawing(path, raw, drawn)
            if set(raw) - {"schema_version", "name", "units", "origin"}:
                tmp = path.with_name(path.name + ".tmp")
                tmp.write_text(json.dumps(raw, indent=1), encoding="utf-8")
                os.replace(tmp, path)
            elif path.is_file():
                path.unlink()
            return {"ok": True, "message": f"Part saved in {path.name}", "part": self.part_dict(), "origin": self._loaded_origin()}

    def _keep_drawing(self, side: Path, said) -> dict:
        """What somebody changed on the part's drawing (part_drawing.py), beside its Python"""
        new, wrong = part_drawing.read(said)
        try:
            raw = json.loads(side.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            raw, wrong = {}, wrong or "The part of this program is not kept, and so its drawing can't be"
        if wrong:
            return {"ok": False, "message": wrong}
        self._put(side, json.dumps({**{k: v for k, v in raw.items() if k != "part_drawing"}, **({"part_drawing": new} if new else {})}, indent=1).encode("utf-8"))
        return {"ok": True, "message": "Kept with the part"}

    @staticmethod
    def _note_drawing(raw: dict, drawn: tuple[str, bytes, str] | None) -> None:
        """the one drawing (kind, bytes, name) of a part, in its .cad.json"""
        for kind in DRAWINGS:
            raw.pop(f"part_{kind}", None)
        if drawn:
            raw[f"part_{drawn[0]}"] = {"name": drawn[2], "mark": hashlib.sha256(drawn[1]).hexdigest()[:16]}

    def _put_drawing(self, side: Path, raw: dict, drawn: tuple[str, bytes, str] | None) -> None:
        """its file beside that; one that is no longer named there goes"""
        if drawn:
            self._put(drawing_file(side, drawn[0]), drawn[1])
        for kind in DRAWINGS:
            if f"part_{kind}" not in raw:
                drawing_file(side, kind).unlink(missing_ok=True)

    def _resize(self, req: dict) -> dict:
        """The loaded program made again from its list of features, as the assistant makes it but without asking one."""
        svc = self._ensure_ai()
        if svc is None:
            return {"ok": False, "message": "This part can't be changed here: what the assistant makes parts with did not start"}
        from voice_assistant import execute_tool_call  # noqa: E402
        with self._lock:
            title, path = self._part_path()
            old = self.part_dict()["spec"]
            st = self.backend.poll()
            if str(req.get("title") or "") != title or not old:
                return {"ok": False, "message": f"{title or 'Nothing'} is loaded now: nothing was made"}
            if not self._machine_idle(st):
                return {"ok": False, "message": f"The machine is {st.interp_state.lower()}: RESET before loading another program"}
            if svc.state != "IDLE":
                return {"ok": False, "message": "The assistant is making something: wait for it, or stop it"}
            why = self._unsaved_edit()
            if why:
                return {"ok": False, "message": why}
            file = self._catalog_file(title)
            kept = self.states.before(file)
            edited = file is not None and self._hand_edited(file) and not kept
            before = self._family(file) if file is not None and not edited else []
            try:
                raw = json.loads(path.read_text(encoding="utf-8"))
                raw = raw if isinstance(raw, dict) else {}
            except (OSError, ValueError, AttributeError):
                raw = {}
        name = raw.get("full_name") or old.get("full_name") or old.get("name")
        # a program somebody changed by hand stays: another full name gives this one a file of its own
        if edited:
            name = self._new_full_name(str(name))
        spec = {**req["spec"], "name": name, "units": old.get("units")}
        asked, svc.proxy.request = svc.proxy.request, raw.get("made_from")       # what this part was asked for with, not the last turn
        try:
            res = execute_tool_call("generate_cad_and_cam_part", {"part_spec": spec}, svc.proxy)
        except Exception as exc:  # noqa: BLE001
            res = {"ok": False, "message": str(exc)}
        finally:
            svc.proxy.request = asked
        if not res.get("ok"):
            return {"ok": False, "message": re.sub(r"^CAD/CAM error: (nothing was made\. )?", "", str(res.get("message") or "The program was not made"))}
        with self._lock:
            part = self.part_dict()
            self._before = {"title": Path(part["title"]).stem.lower(), "files": before} if before else None
            new = Path(part["title"]).stem
            self.states.after(self._catalog_file(part["title"]), "made")
            self.states.kept.made(new, raw, {})
            return {"ok": True, "message": f"{new} is made. {Path(title).stem} was changed by hand and stays as it is" if edited else f"{new} is made again",
                    "warnings": res.get("warnings") or [], "part": part}

    def _new_full_name(self, name: str) -> str:
        """NAME_2, NAME_3, ...: the first that no program is called and no part was made as."""
        files = self.backend.list_catalog()
        taken = {p.stem.upper() for p in files}
        for p in files:
            try:
                taken.add(str(json.loads(p.with_name(f"{p.stem}.cad.json").read_text(encoding="utf-8")).get("full_name") or "").upper())
            except (OSError, ValueError, AttributeError):
                pass
        return next((n for n in (f"{name}_{i}" for i in range(2, 1000)) if n.upper() not in taken), name)

    def _loaded_sidecar(self) -> dict:
        try:
            raw = json.loads(self._part_path()[1].read_text(encoding="utf-8"))
        except (OSError, ValueError, AttributeError):
            raw = None
        return raw if isinstance(raw, dict) else {}

    # ---- what a new size replaces
    def _catalog_file(self, title: str) -> Path | None:
        return next((p for p in self.backend.list_catalog() if p.name.lower() == str(title).lower()), None)

    @staticmethod
    def _family(p: Path) -> list[tuple[Path, bytes]]:
        """A program and what belongs to it, as they are now."""
        ends = (".cad.json", *(f".cad.{kind}" for kind in DRAWINGS), ".args")
        try:
            return [(q, q.read_bytes()) for q in p.parent.iterdir() if q.is_file() and (q == p or q.name.lower() in [p.stem.lower() + e for e in ends])]
        except OSError:
            return []

    @staticmethod
    def _hand_edited(p: Path) -> bool:
        """The program in this file is not the one that was made for its part. Unknown (made before this was kept): False."""
        try:
            mark = json.loads(p.with_name(f"{p.stem}.cad.json").read_text(encoding="utf-8")).get("made_text")
            return bool(mark) and mark != program_mark(p.read_text(encoding="utf-8", errors="replace"), p.suffix.lower() == ".dp")
        except (OSError, ValueError, AttributeError):
            return False

    def _unsaved_edit(self) -> str:
        """Why the loaded program must not be replaced yet: it has changes that are in no file. "" when it has none."""
        info = self.backend.program_info()
        p = self._catalog_file(self._file_title(info))
        if not info.get("is_dp") or p is None:
            return ""
        try:
            saved = self._same_dp_program(str(info.get("source_text") or ""), p.read_text(encoding="utf-8", errors="replace"))
        except OSError:
            return ""
        return "" if saved and not self._kept_back() else "Its program has changes that are not saved. Save them (Code, Program, Conversational, Save) or undo them first"

    def _not_in_a_file(self, info: dict) -> str:
        """What the page says beside the name: 'text': the conversational program was changed since it was saved, 'new': it was typed here and is in no file, "": all of it is in one"""
        if not info.get("is_dp") or not str(info.get("source_text") or "").strip():
            return ""
        return "new" if self._catalog_file(self._file_title(info)) is None else "text" if self._unsaved_edit() else ""

    def _save_open(self, name: str) -> dict:
        """The loaded conversational program as it is now, into its own file; into a new one (name, or its own with a number) where it has none, or came with the page. How it was before stays in its states."""
        with self._lock:
            info = self.backend.program_info()
            if not self._not_in_a_file(info) and not name:
                return {"ok": True, "message": "", "name": self._file_title(info)}
            if self._kept_back():
                return {"ok": False, "message": self._kept_back()}
            p, folder = self._catalog_file(self._file_title(info)), Path(self.backend.program_dir)
            with self.core._lock:
                text = self.core._current_dp_text()
            own = p is not None and p.parent == folder and not self._file_origin(p).get("example")
            if own and not name:
                target = p
            else:
                stem = re.sub(r"[^A-Za-z0-9_-]+", "_", name or (p.stem if p else str(info.get("title") or "").split(".")[0])).strip("_")[:36] or "PROGRAM"
                taken = {q.stem.lower() for q in self.backend.list_catalog()}
                target = folder / f"{next(n for n in (stem, *(f'{stem}_{i}' for i in range(2, 10_000))) if n.lower() not in taken)}.dp"
            idle = self._machine_idle(self.backend.poll())
            if target != p and not idle:
                return {"ok": False, "message": "The machine is running: save it when it has stopped"}
            folder.mkdir(parents=True, exist_ok=True)
            self.states.before(target if target.exists() else None)
            _, side = self._part_path()
            args = self._loaded_args()
            self._put(target, (text if text.endswith("\n") else text + "\n").encode("utf-8"))
            if target != p:
                if side is not None and side.is_file():
                    shutil.copyfile(side, target.with_name(f"{target.stem}.cad.json"))       # its block and its part go with it
                    copy_drawings(side, target.with_name(f"{target.stem}.cad.json"))
                if args and (args != "--units inch" or "metric" in target.stem.lower()):
                    self._put(target.with_name(f"{target.stem}.args"), (args + "\n").encode("utf-8"))
            self.states.after(target, "hand")
            if target != p:
                ok, msg = self._load_catalog_file(target)
                if not ok:
                    return {"ok": False, "message": msg}
            return {"ok": True, "message": f"Saved as {target.stem}" if target != p else f"{target.stem} is saved", "name": target.name}

    def _go_back(self, title: str) -> dict:
        """The program, its part and all that belongs to it as they were before the last new size; once more: forward again."""
        with self._lock:
            now, st = self._part_path()[0], self.backend.poll()
            p, kept = self._catalog_file(now), self._before
            if title != now or p is None or not kept or kept["title"] != p.stem.lower():
                return {"ok": False, "message": "What it was before is not known any more"}
            if not self._machine_idle(st):
                return {"ok": False, "message": f"The machine is {st.interp_state.lower()}: RESET before loading another program"}
            why = self._unsaved_edit()
            if why:
                return {"ok": False, "message": why}
            new, aside, held = self._family(p), "", self.states.before(p)
            kept_as = self._catalog_file(kept.get("aside") or "")         # by the Back before this one
            if not held and self._hand_edited(p) and not (kept_as and kept_as.read_bytes() == p.read_bytes()):       # changed by hand since: that goes on under another name
                names = {q.stem.lower() for q in self.backend.list_catalog()}
                aside = next(n for n in (f"{p.stem[:8 - len(str(i)) - 1]}_{i}" for i in range(2, 1000)) if n.lower() not in names)
                for q, body in new:
                    self._put(q.with_name(aside + q.name[len(p.stem):]), body)
            for q, body in kept["files"]:
                self._put(q, body)
            old = {q for q, _ in kept["files"]}
            for q, _ in new:
                if q not in old:
                    q.unlink(missing_ok=True)
            self._before = {**kept, "files": new, **({"aside": aside + p.suffix} if aside else {})}
            file = next((q for q in old if q.suffix.lower() in (".dp", ".ngc", ".nc", ".tap")), None)
            ok, msg = self._load_catalog_file(file, keep=False) if file else (False, "there is no program")
            self.states.after(file, "back")
            self._cad_rev += 1
            return {"ok": bool(ok), "message": (f"{p.stem} is as it was before" + (f". What you changed in it is in {aside}" if aside else "")) if ok else msg, "part": self.part_dict()}

    def _name_for_model(self, name: str, request: dict) -> str:
        """The assistant may replace what it made in the same chat, unless somebody changed it by hand; nothing else: another name then."""
        files = self.backend.list_catalog()
        for n in range(1, 100):
            end = "" if n == 1 else f"_{n}"
            want = name[:8 - len(end)] + end
            there = [p for p in files if p.stem.lower() == want.lower()]
            if not there:
                return want
            try:
                raw = json.loads(there[0].with_name(f"{there[0].stem}.cad.json").read_text(encoding="utf-8"))
            except (OSError, ValueError):
                raw = {}
            made = raw.get("made_from") if isinstance(raw.get("made_from"), dict) else {}
            if len(there) == 1 and there[0].suffix.lower() in (".dp", ".ngc") and made.get("chat") and made.get("chat") == request.get("chat") and (not self._hand_edited(there[0]) or self.states.before(there[0])) and not (self._file_title(self.backend.program_info()).lower() == there[0].name.lower() and self._unsaved_edit()):
                return want
        return name

    @staticmethod
    def _put(path: Path, body: bytes) -> None:
        tmp = path.with_name(path.name + ".tmp")
        tmp.write_bytes(body)
        os.replace(tmp, path)

    def _make_from_part(self, make, script: str, setup: str, cam: dict, drawn: tuple[str, bytes, str] | None = None, notes: list | None = None, cuts: dict | None = None) -> dict:
        """A program the PART page wrote: into the catalog with its part and stock block, then loaded.
        Nothing is written unless it can be loaded."""
        if not isinstance(make, dict):
            return {"ok": False, "message": "No program to make"}
        name, kind, text = str(make.get("name") or ""), make.get("kind"), make.get("text")
        units = make.get("units")
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", name):
            return {"ok": False, "message": "Program names use letters, 0-9, - and _ (40 max)"}
        if isinstance(text, str) and len(text) > PROGRAM_MOST:
            return {"ok": False, "message": f"This program would be {len(text) / PROGRAM_MOST:.1f} times as long as one can be here. A coarser finish makes it shorter"}
        if kind not in ("ngc", "dp") or units not in ("mm", "inch") or not isinstance(text, str) or not text:
            return {"ok": False, "message": "The program from the part can't be read"}
        try:
            stock = make["stock"]
            box = {a: [round(float(stock["min"][i]), 4), round(float(stock["max"][i]), 4)] for i, a in enumerate("xyz")}
        except (KeyError, IndexError, TypeError, ValueError):
            return {"ok": False, "message": "The program from the part has no stock block"}
        if not all(math.isfinite(v) for ab in box.values() for v in ab) or any(b <= a for a, b in box.values()):
            return {"ok": False, "message": "The program from the part has no stock block"}
        st = self.backend.poll()
        if not self._machine_idle(st):
            return {"ok": False, "message": f"The machine is {st.interp_state.lower()}: RESET before loading another program"}
        folder = Path(self.backend.program_dir)
        same_part = self._same_drawing(name, drawn, script) if drawn and self.states.on and not make.get("overwrite") and not make.get("sizes") and make.get("same") != "no" else ""
        if same_part == "other" and make.get("same") != "yes":
            return {"ok": False, "exists": True, "revised": True, "message": f"{name} was made from another {drawn[2]}"}
        if same_part:
            make = {**make, "overwrite": True, "switch": True}
        asked = self._taken_model if self._taken_model and make.get("model") == self._taken_model["id"] else None
        if asked:
            name = self._name_for_model(name, asked.get("request") or {})
            make = {**make, "overwrite": True}
        target, side, args = (folder / f"{name}{ext}" for ext in (f".{kind}", ".cad.json", ".args"))
        # one stem is one program: its .cad.json and .args belong to it
        there = [p for p in self.backend.list_catalog() if p.stem.lower() == name.lower()]
        same = next((p for p in there if p.name.lower() == target.name.lower()), None)
        if same is not None and same.name != target.name:           # NAME.DP from the editor is NAME.dp made again
            target = same
            side, args = (target.with_name(f"{target.stem}{ext}") for ext in (".cad.json", ".args"))
        others = [p for p in there if p.name != target.name]
        # (switch: the page's own program written the other way, as G-code or as events: it takes the place of the one before)
        was = others[0] if len(others) == 1 and same is None and make.get("switch") is True and make.get("overwrite") and others[0].parent == folder and not self._file_origin(others[0]).get("example") else None
        if others and was is None:
            return {"ok": False, "message": f"{others[0].name} already uses this name: give another"}
        if was is not None:
            target = was.with_suffix(f".{kind}")
            side, args = (was.with_name(f"{was.stem}{ext}") for ext in (".cad.json", ".args"))
            if self._hand_edited(was) and not make.get("replace_edited") and not self.states.before(was):
                return {"ok": False, "edited": True, "message": f"{was.name} was changed by hand"}
        if there and not make.get("overwrite"):
            return {"ok": False, "exists": True, "message": f"{target.name} already exists in the catalog" + (" and was changed by hand" if same is not None and self._hand_edited(same) else "")}
        before = []
        # (ask_edited: the page asks before what somebody changed by hand is replaced; replace_edited: it has asked)
        if (make.get("sizes") or make.get("ask_edited")) and same is not None and self._hand_edited(same) and not make.get("replace_edited") and not self.states.before(same):
            return {"ok": False, "edited": True, "message": f"{same.name} was changed by hand"}
        if make.get("sizes") or make.get("ask_edited"):
            why = self._unsaved_edit()
            if why:
                return {"ok": False, "message": why}
        if make.get("sizes") and same is not None:
            before = self._family(same)
        old = next((q for q in (same, was) if q is not None), None)
        by_hand = old is not None and self._hand_edited(old)
        kept, had = self.states.before(old), self._side_of(old)
        if kind == "dp":
            res = validate_dp_program(text, units=units, name=target.name)
            if not res.ok:
                return {"ok": False, "message": f"The program was not made: {'; '.join(str(e) for e in res.errors)[:200]}"}
        took, wrong = self.levels.check(make.get("take"))          # (tools without a number that it uses: they get theirs with it, or it isn't kept)
        if wrong:
            return {**wrong, "tools": self.tools_dict()}
        folder.mkdir(parents=True, exist_ok=True)
        if kind == "ngc":
            text = app_version.stamped(text)
        cam = tool_levels.job_now(cam, {**self.levels.library.taken, **took})
        raw = {"schema_version": 1, "name": name, "units": units, "origin": "corner", "stock_bbox": box,
               "stock": {a: round(b - c, 4) for a, (c, b) in box.items()},
               "part_script": script, "part_setup": setup, "part_cam": cam, "made_text": program_mark(text, kind == "dp")}
        if isinstance(make.get("material"), str) and make["material"].strip():
            raw["material"] = make["material"].strip()[:60]
        if notes:
            raw["part_notes"] = notes
        used = make.get("with") if isinstance(make.get("with"), dict) else {}
        used = {str(int(t)): [round(float(v[0]), 5), str(v[1])[:80]] for t, v in list(used.items())[:80] if str(t).isdigit() and isinstance(v, list) and len(v) == 2 and isinstance(v[0], (int, float)) and math.isfinite(v[0])}
        if used:                     # what its tools were then: {number: [diameter in inches, words]}
            raw["made_with"] = used
        if cuts:                     # what each cut is made with and what else it could be (next_cuts.js)
            raw["part_cuts"] = cuts
        if asked:                    # what the chat began with stays, whatever was changed since
            request = asked.get("request") or {}
            try:
                old = json.loads(side.read_text(encoding="utf-8")).get("made_from") or {}
            except (OSError, ValueError, AttributeError):
                old = {}
            raw["made_from"] = old if old.get("chat") and old.get("chat") == request.get("chat") else {k: str(request.get(k) or "")[:2000] for k in ("kind", "text", "chat")}
            self._taken_model = None
        elif make.get("sizes"):      # the same part with other sizes: the program itself, or another one beside it
            try:
                old = json.loads(side.read_text(encoding="utf-8")).get("made_from") if there else None
            except (OSError, ValueError, AttributeError):
                old = None
            if make.get("side"):
                loaded = self._loaded_sidecar()            # a second side as G-code is still that of the same first one
                made = loaded.get("made_from")
                if isinstance(made, dict) and made.get("kind") == "side":
                    old = made
                else:
                    first, left = Path(self._part_path()[0]).stem, make.get("left") is True
                    program = next((p for p in self.backend.list_catalog() if p.stem.lower() == first.lower()), None) if left else None
                    old = {"kind": "side", "text": first, "piece": self._piece_mark(loaded, program), **({"left": True} if left else {})}
                if _is_turn(make.get("turn")):
                    old = {**old, "turn": make["turn"]}
                if make.get("face") in FACES:
                    old = {**{k: v for k, v in old.items() if k != "after"}, "face": make["face"], "called": str(make.get("called") or "") if re.fullmatch(r"[a-z]{1,10}", str(make.get("called") or "")) else ""}
                if isinstance(make.get("after"), list):          # the programs whose cuts it counts on
                    old = {**old, "after": {str(n)[:40]: self._cuts_mark(str(n)) for n in make["after"][:8]}}
            raw["made_from"] = old if isinstance(old, dict) else {"kind": "sizes", "text": Path(self._part_path()[0]).stem}
        if make.get("sizes") and side.is_file():          # the same part with other sizes: what was changed on its drawing stays
            try:
                raw.update({k: v for k, v in {"part_drawing": part_drawing.kept(json.loads(side.read_text(encoding="utf-8")))}.items() if v})
            except (ValueError, AttributeError):
                pass
        self._note_drawing(raw, drawn)
        # (sizes and cuts that made another program are made: nothing of them waits at the one they were typed for)
        typed_at = (Path(self._part_path()[0]).stem, self._loaded_sidecar()) if make.get("changed") is True and make.get("sizes") else None
        undo = tool_levels.Undo([self.levels.library.path(), self.backend.tool_table_path, TOOLS_OUT_FILE, target, side, args, *(drawing_file(side, q) for q in DRAWINGS)]) if took else None
        try:
            self.levels.take(took)
            self._put_drawing(side, raw, drawn)
            for path, body in ((target, text), (side, json.dumps(raw, indent=1))):
                self._put(path, body.encode("utf-8"))
            if kind == "dp" and units == "mm":
                args.write_text("--units mm\n", encoding="utf-8")
            elif args.is_file():
                args.unlink()
        except Exception as e:
            if undo is None:
                raise
            undo.back()
            self._tools_changed()
            return {"ok": False, "message": f"Not kept: {e}", "tools": self.tools_dict()}
        finally:
            if undo is not None:
                undo.drop()
        if took:
            self._tools_changed()
        ok, msg = self._load_catalog_file(target, keep=False)
        self.states.after(target, "made")
        self.states.kept.made(target.stem, had, raw)
        if typed_at and ok and typed_at[0].lower() != target.stem.lower():
            self.states.kept.made(*typed_at, raw)
        if was is not None and ok:
            (folder / ".deleted").mkdir(exist_ok=True)
            os.replace(was, folder / ".deleted" / f"{was.name}.{time.strftime('%Y%m%d-%H%M%S')}")
        self.small.made(target, was if ok else None)
        if make.get("sizes"):
            self._before = {"title": target.stem.lower(), "files": before} if before else None
        said = ". What was changed in it by hand is in its list of earlier states" if by_hand and kept else ""
        return {"ok": bool(ok), "message": f"Made and loaded {target.name}{said}" if ok else f"{target.name} is in the catalog but did not load: {msg}", **({"again": True} if kept else {}),
                "part": self.part_dict(), **({"tools": self.tools_dict()} if took else {})}

    @staticmethod
    def _side_of(p: Path | None) -> dict:
        try:
            raw = json.loads(p.with_name(f"{p.stem}.cad.json").read_text(encoding="utf-8")) if p is not None else {}
        except (OSError, ValueError):
            raw = {}
        return raw if isinstance(raw, dict) else {}

    def _same_drawing(self, name: str, drawn: tuple[str, bytes, str], script: str) -> str:
        """Is the program of this name the same part: from a drawing of the same name, the same body of it, lying the same way? "same": from this very drawing, "other": it
        was another one of that name (a newer one, or another part's): somebody has to say it. "": it is not"""
        p = next((q for q in self.backend.list_catalog() if q.stem.lower() == name.lower()), None)
        o = self._file_origin(p) if p is not None else {}
        lies = lambda s: [re.findall(rf'^part = step\([^)\n]*\b{k}=("?[-+\w]+)', s, re.M) for k in ("up", "turn", "body")]         # noqa: E731
        if not o or o.get("example") or o.get("other_side") or str(o.get(drawn[0]) or "").lower() != drawn[2].lower():
            return ""
        raw = self._side_of(p)
        if lies(str(raw.get("part_script") or "")) != lies(script):
            return ""
        return "same" if (raw.get(f"part_{drawn[0]}") or {}).get("mark") == hashlib.sha256(drawn[1]).hexdigest()[:16] else "other"

    def _workpiece_saved(self, name: str, message: str) -> dict:
        out = {"ok": True, "message": message, "program": self.program_dict()}
        if name:
            WebConsole._preview_cache = {}      # its key holds the sidecar's mtime, too coarse on some file systems
            out["preview"] = self.catalog_preview(name)
        return out

    # ------------------------------------------------------------------ program editor
    # The editor works on the ConvoMill program in the core (the one the keypad edits too). Every
    # change goes through ConsoleCore.apply_program_edit, which keeps an undo stack, validates the
    # program and reloads it into LinuxCNC when the machine is idle. Nothing changes until the
    # page sends an explicit edit (Apply / Insert / Delete ...).
    def _over(self) -> str:
        """The title of a G-code file that is loaded while the core still has the conversational program from
        before it; "" when what is loaded is that program."""
        info = self.backend.program_info()
        return str(info.get("title") or "G-code") if info.get("source_text") and not info.get("is_dp") and not self._pending_load else ""

    def _kept_back(self) -> str:
        """Why the edited program is not the one that would be cut: it has an error, so LinuxCNC still has the
        one from before the edit. "" when they are the same, or when it only waits for the machine."""
        if time.monotonic() - self._kept_at < 0.2:         # asked for with every state: the text is not put together each time
            return self._kept[1]
        self._kept_at = time.monotonic()
        now = (self.edit_version(), self.backend.program_version())
        if now[0] != self._seen[0] and now[1] == self._seen[1] and self._over():
            self._refused = now[1]                         # changed, by whomever, over a G-code file, and still that is loaded
        self._seen = now
        key = (*now, self._pending_load, self._refused)
        if self._kept[0] != key:
            core, why = self.core, ""
            info = self.backend.program_info()
            with core._lock:
                text, units, name = (core._current_dp_text() if core.prog_blocks else ""), core._loaded_units, core.prog_name
                extra = core._loaded_extra_offsets
            loaded = str(info.get("source_text") or "").strip()
            if text and (info.get("is_dp") or self._refused == key[1]) and not self._pending_load and text.strip() != loaded and not self._same_dp_program(text, loaded):
                res = validate_dp_program(text, units=units, name=f"{name}.DP", extra_offsets=extra)
                if not res.ok:
                    why = f"The edited program has an error and is not loaded: {(getattr(res, 'errors', None) or ['it can not be read'])[0]}"
                elif not info.get("is_dp"):
                    why = f"The edited program could not be loaded: {self._over()} is still in the machine"
            self._kept = (key, why)
        return self._kept[1]

    def edit_version(self) -> int:
        core = self.core
        with core._lock:
            text = core.prog_name + "\n" + core._current_dp_text() + f"\n{len(core._voice_undo_stack)}"
        return zlib.crc32(text.encode("utf-8"))

    def editor_dict(self) -> dict:
        core = self.core
        snap = core.program_blocks_snapshot()
        with core._lock:
            dp_text = core._current_dp_text()
            units = core._loaded_units
            extra = core._loaded_extra_offsets
            inhibited = bool(core._program_edit_inhibited())
        res = validate_dp_program(dp_text, units=units, name=f"{snap['prog_name']}.DP", extra_offsets=extra)
        # validation messages name their event ("line 9 (N7.5): ..."): attach them to it
        problems: dict[str, list[str]] = {}
        for msg in list(getattr(res, "errors", [])) + list(getattr(res, "warnings", [])):
            m = re.search(r"\(N([0-9.]+)\):\s*(.*)", str(msg))
            if m:
                problems.setdefault(m.group(1), []).append(m.group(2))
        contexts = self._compute_program_contexts(snap["blocks"], initial_units=units)
        blocks = []
        all_warnings = [str(w) for w in getattr(res, "warnings", [])]
        for idx, b in enumerate(snap["blocks"]):
            spec = AUTH_EVENT_BY_ID.get(b["event_id"])
            cyc = _x_cycle_for_fields(b["fields"]) if b["event_id"] == "X" else None
            pre_ctx, post_ctx, geom_issues = contexts[idx]
            blk_probs = list(problems.get(str(b["seq"]), []))
            for gi in geom_issues:
                if gi not in blk_probs:
                    blk_probs.append(gi)
                w_line = f"line {idx + 2} (N{b['seq']}): {gi}"
                if w_line not in all_warnings:
                    all_warnings.append(w_line)
            blocks.append({
                "index": b["index"], "seq": b["seq"], "event_id": b["event_id"], "fields": b["fields"],
                "line": b["line"],
                "cycle_g": cyc.g if cyc is not None else None,
                "cycle_name": cyc.name if cyc is not None else None,
                "cycle_label": f"X{cyc.g} {cyc.name}" if cyc is not None else None,
                "title": cyc.name if cyc is not None else (spec.screen_title if spec else f"EVENT {b['event_id']}"),
                "missing": ConsoleCore._required_fields_for_event(b["event_id"], b["fields"]),
                "problems": blk_probs,
                "geometry_issues": geom_issues,
                "ctx": pre_ctx,
                "post_ctx": post_ctx,
            })
        preview = self._editor_preview(snap, dp_text, units, res, problems)
        if preview and preview.get("ok") and "tool_profiles" in preview:
            tool_profiles = preview["tool_profiles"]
        else:
            ed_gcode = str(getattr(res, "gcode", "") or "")
            if not ed_gcode:
                ed_gcode = str(self.backend.program_info().get("gcode") or "")
            tool_profiles = self._infer_profiles_for_gcode(ed_gcode)
        return {
            "preview": preview,
            "prog_name": snap["prog_name"],
            "units": snap["units"],
            "undo_depth": snap["undo_depth"],
            "version": self.edit_version(),
            "default_tool": self._starter_tool(),
            "tool_profiles": tool_profiles,
            "blocks": blocks,
            "valid": bool(res.ok),
            "errors": [str(e) for e in getattr(res, "errors", [])],
            "warnings": all_warnings,
            "inhibited": inhibited,
            "pending_load": self._pending_load,
            "over": self._over(),
            "text": dp_text,
            "events": EVENT_SPECS,
            "cycles": EXT_CYCLE_SPECS,
            "cycle_groups": EXT_CYCLE_GROUPS,
        }

    def _preview_dp_blocks(self, prog_name: str, blocks: list[dict], units: str, bad_seqs: set[str]) -> dict:
        kept = [b for b in blocks if str(b["seq"]) not in bad_seqs]
        text = build_dp_program(prog_name, [b["line"] for b in kept], include_end=True)
        try:
            pv = preview_dp_text(text, name=f"{prog_name}.DP", units=units,
                                 tool_diameters=self._tool_table())
        except Exception as exc:  # noqa: BLE001
            pv = {"ok": False, "error": str(exc)}
        skipped = [str(b["seq"]) for b in blocks if str(b["seq"]) in bad_seqs]
        if not pv.get("ok"):
            return {"ok": False, "error": str(pv.get("error") or ""), "skipped": skipped}
        # display line (non-empty lines of the text) -> event number
        seq_of_line: dict[int, str] = {}
        for i, ln in enumerate([l for l in text.splitlines() if l.strip()], start=1):
            m = re.match(r"^\s*(?:/\s*)?N0*([0-9.]+)\s*\(", ln)
            if m:
                seq_of_line[i] = m.group(1)
        seq_to_ngc: dict[str, list[int]] = {}
        for ngc_ln, dp_ln in (pv.get("source_map") or {}).items():
            if int(dp_ln) in seq_of_line:
                seq_to_ngc.setdefault(seq_of_line[int(dp_ln)], []).append(int(ngc_ln))
        gcode = str(pv.get("gcode") or "")
        changes = tool_changes(gcode)
        return {
            "ok": True,
            "skipped": skipped,
            "seq_to_ngc": seq_to_ngc,
            "result": _segments_result(pv.get("segments") or [], changes=changes, gcode=gcode),
            "tool_profiles": self._infer_profiles_for_gcode(gcode),
        }

    @staticmethod
    def _same_dp_program(a: str, b: str) -> bool:
        """True when two ConvoMill texts represent the same sequence of blocks (ignoring
        blank lines, header casing, spacing, or optional trailing '$')."""
        ca = dp_canon(a)
        cb = dp_canon(b)
        return bool(ca) and ca == cb

    def _editor_preview(self, snap: dict, dp_text: str, units: str, res, problems: dict) -> dict | None:
        """The editor's program drawn while it is not what LinuxCNC has loaded (it has errors, or
        the machine is busy): translated without the events that have errors, so new and changed
        events show at once. None when the editor and the loaded program are the same."""
        info = self.backend.program_info()
        loaded = str(info.get("source_text") or "").strip()
        if not snap["blocks"]:
            return None
        if not self._pending_load and bool(res.ok) and (
            dp_text.strip() == loaded or (info.get("is_dp") and self._same_dp_program(dp_text, loaded))     # (G-code is no such program, and long)
        ):
            return None
        bad = set()
        for msg in getattr(res, "errors", []):
            m = re.search(r"\(N([0-9.]+)\):", str(msg))
            if m:
                bad.add(m.group(1))
        return self._preview_dp_blocks(snap["prog_name"], snap["blocks"], units, bad)

    def _parse_preview_dp_line(self, raw_text: str, seq_str: str, fallback_eid: str = "") -> tuple[ProgBlock | None, str]:
        s = str(raw_text or "").strip()
        if not s:
            return None, "Empty block text"
        slash_prefix = ""
        if s.startswith("/"):
            slash_prefix = "/ "
            s = s[1:].strip()
        m_n = re.match(r"^N\s*(\d+(?:\.\d*)?|\.\d+)\s*(.*)$", s, re.I)
        use_seq = seq_str
        body = s
        if m_n:
            use_seq = m_n.group(1).rstrip(".") or seq_str
            body = m_n.group(2).strip()
        norm_body, kind = normalize_mdi_dp_block(body)
        if kind != "dp":
            # In the ConvoMill editor, bare X<1..19> ... (without decimal) can be an X cycle
            mx = re.match(r"^X(\d+)(?:\s+(.*)|\s*)$", body, re.I)
            if mx and 1 <= int(mx.group(1)) <= 19 and (
                not fallback_eid or fallback_eid == "X" or fallback_eid in ("8", "9", "T", "E", "G")
            ):
                tail = (mx.group(2) or "").strip()
                norm_body = f"(X)G{mx.group(1)} {tail}$" if tail else f"(X)G{mx.group(1)}$"
            elif fallback_eid and re.match(r"^[A-Z]", body, re.I):
                norm_body = f"({fallback_eid}) {body}$"
            else:
                return None, f"Could not parse ConvoMill block '{raw_text}'"
        line_txt = f"{slash_prefix}N{use_seq}{norm_body}"
        blk = _parse_single_dp_line(line_txt)
        if blk is None:
            return None, f"Could not parse ConvoMill block '{raw_text}'"
        return blk, ""

    def _preview_edit_draft(self, req: dict, snap: dict) -> dict:
        blocks = snap["blocks"]
        prog_name = snap["prog_name"]
        units = str(snap.get("units") or self._units())
        if isinstance(req.get("lines"), list):
            draft_blocks: list[dict] = []
            for i, ln in enumerate(req["lines"]):
                s = str(ln or "").strip()
                if not s or s.upper() in ("END", "END$", "END#", "%"):
                    continue
                if not draft_blocks and s.startswith("(") and s.endswith((")", ")$", ")#")) and not re.match(r"^\(\s*[0-9CESPRTGMX]\s*/?\s*\)", s, re.I):
                    continue
                blk, err = self._parse_preview_dp_line(s, str(i + 1))
                if blk is None:
                    return {"ok": False, "result": None, "problems": [err], "geometry_issues": [],
                            "block_ctx": None, "focus_line": i + 2, "message": err, "error": err}
                seq_s = format_block_seq(blk, len(draft_blocks))
                draft_blocks.append({
                    "index": len(draft_blocks), "seq": seq_s, "event_id": blk.event_id,
                    "fields": dict(blk.fields), "line": blk.format(len(draft_blocks) + 1),
                })
            focus_idx = max(0, min(len(draft_blocks) - 1, int(req.get("idx") or 0))) if draft_blocks else 0
            focus_seq = draft_blocks[focus_idx]["seq"] if draft_blocks else "1"
        else:
            is_insert = bool(req.get("insert"))
            mode = str(req.get("mode") or "after").strip().lower()
            seq = str(req.get("seq", "") or "").strip()
            after_seq = str(req.get("after_seq", "") or "").strip()
            before_seq = str(req.get("before_seq", "") or "").strip()
            pos = None
            if seq:
                pos = next((i for i, b in enumerate(blocks) if b["seq"] == seq), None)
            elif after_seq:
                if after_seq.lower() == "end":
                    pos = len(blocks) - 1
                else:
                    pos = next((i for i, b in enumerate(blocks) if b["seq"] == after_seq), None)
            elif before_seq:
                pos = next((i for i, b in enumerate(blocks) if b["seq"] == before_seq), None)
                mode = "before"
            if pos is None and req.get("idx") is not None:
                try:
                    pos = int(req.get("idx"))
                except (TypeError, ValueError):
                    pos = None
            if pos is None:
                pos = max(0, len(blocks) - 1) if blocks else 0

            draft_blocks = [
                {"index": b["index"], "seq": b["seq"], "event_id": b["event_id"],
                 "fields": dict(b["fields"]), "line": b["line"]}
                for b in blocks
            ]
            if is_insert:
                ins_idx = max(0, min(len(draft_blocks), pos if mode == "before" else pos + 1))
                if ins_idx == 0:
                    target_seq = "0.5" if draft_blocks else "1"
                else:
                    pb_list = [ProgBlock(b["event_id"], dict(b["fields"]), seq=b["seq"]) for b in draft_blocks]
                    target_seq = next_inserted_seq(pb_list, ins_idx - 1)
                fallback_eid = str(req.get("event_id") or "").strip().upper()
            else:
                if not draft_blocks:
                    ins_idx = 0
                    target_seq = "1"
                    fallback_eid = ""
                    is_insert = True
                else:
                    ins_idx = max(0, min(len(draft_blocks) - 1, pos))
                    target_seq = draft_blocks[ins_idx]["seq"]
                    fallback_eid = draft_blocks[ins_idx]["event_id"]

            if req.get("event_id") and isinstance(req.get("fields"), dict):
                eid = str(req.get("event_id") or "").strip().upper()
                if eid not in AUTH_EVENT_BY_ID:
                    msg = f"Unknown ConvoMill event '{eid}'"
                    return {"ok": False, "result": None, "problems": [msg], "geometry_issues": [],
                            "block_ctx": None, "focus_line": ins_idx + 2, "message": msg, "error": msg}
                clean_f = {str(k).upper()[:1]: str(v).strip() for k, v in req["fields"].items() if str(v).strip()}
                pb = ProgBlock(eid, clean_f, seq=target_seq)
            else:
                pb, err = self._parse_preview_dp_line(req.get("text", ""), target_seq, fallback_eid=fallback_eid)
                if pb is None:
                    contexts = self._compute_program_contexts(draft_blocks, initial_units=units) if draft_blocks else []
                    ctx_idx = max(0, min(len(contexts) - 1, ins_idx)) if contexts else -1
                    bctx = contexts[ctx_idx][0] if ctx_idx >= 0 else {"tool": 0, "tool_dia": 0.0, "rpm": 0, "feed": 0, "units": units}
                    return {"ok": False, "result": None, "problems": [err], "geometry_issues": [],
                            "block_ctx": bctx, "focus_line": ins_idx + 2, "focus_seq": target_seq,
                            "message": err, "error": err}
            focus_seq = format_block_seq(pb, ins_idx)
            entry = {
                "index": ins_idx, "seq": focus_seq, "event_id": pb.event_id,
                "fields": dict(pb.fields), "line": pb.format(ins_idx + 1),
            }
            if is_insert:
                draft_blocks.insert(ins_idx, entry)
            else:
                draft_blocks[ins_idx] = entry
            for idx_i, blk_d in enumerate(draft_blocks):
                blk_d["index"] = idx_i
            focus_idx = ins_idx

        focus_line = focus_idx + 2
        if not draft_blocks:
            return {"ok": True, "result": {"segments": [], "bounds": None}, "tool_profiles": self._infer_profiles_for_gcode(""),
                    "problems": [], "geometry_issues": [],
                    "block_ctx": {"tool": 0, "tool_dia": 0.0, "rpm": 0, "feed": 0, "units": units},
                    "focus_line": focus_line, "focus_seq": focus_seq, "seq_to_ngc": {}, "skipped": []}

        contexts = self._compute_program_contexts(draft_blocks, initial_units=units)
        block_ctx, _post_ctx, geom_issues = contexts[focus_idx]
        dp_text = build_dp_program(prog_name, [b["line"] for b in draft_blocks], include_end=True)
        res = validate_dp_program(dp_text, units=units, name=f"{prog_name}.DP", extra_offsets=self.core._loaded_extra_offsets)

        problems: dict[str, list[str]] = {}
        err_seqs: set[str] = set()
        for msg in getattr(res, "errors", []):
            m = re.search(r"\(N([0-9.]+)\):\s*(.*)", str(msg))
            if m:
                err_seqs.add(m.group(1))
                problems.setdefault(m.group(1), []).append(m.group(2))
        for msg in getattr(res, "warnings", []):
            m = re.search(r"\(N([0-9.]+)\):\s*(.*)", str(msg))
            if m:
                problems.setdefault(m.group(1), []).append(m.group(2))

        focus_problems = list(problems.get(focus_seq, []))
        for gi in geom_issues:
            if gi not in focus_problems:
                focus_problems.append(gi)

        if focus_seq in err_seqs:
            err_msg = "; ".join(focus_problems) or "Block has errors"
            return {
                "ok": False, "result": None, "problems": focus_problems,
                "geometry_issues": geom_issues, "block_ctx": block_ctx,
                "focus_line": focus_line, "focus_seq": focus_seq,
                "seq_to_ngc": {}, "skipped": sorted(err_seqs),
                "error": err_msg, "message": err_msg,
            }

        pv = self._preview_dp_blocks(prog_name, draft_blocks, units, err_seqs)
        if not pv.get("ok"):
            err_msg = str(pv.get("error") or "") or "; ".join(focus_problems)
            return {
                "ok": False, "result": None, "problems": focus_problems,
                "geometry_issues": geom_issues, "block_ctx": block_ctx,
                "focus_line": focus_line, "focus_seq": focus_seq,
                "seq_to_ngc": {}, "skipped": pv.get("skipped", []),
                "error": err_msg, "message": err_msg,
            }
        return {
            "ok": True,
            "result": pv["result"],
            "tool_profiles": pv.get("tool_profiles") or {},
            "problems": focus_problems,
            "geometry_issues": geom_issues,
            "block_ctx": block_ctx,
            "focus_line": focus_line,
            "focus_seq": focus_seq,
            "seq_to_ngc": pv["seq_to_ngc"],
            "skipped": pv["skipped"],
            "error": "",
            "message": "",
        }

    def edit(self, req: dict) -> dict:
        """One editor action. Returns {"ok", "message", "seq"?, "missing"?, "editor"}."""
        act = str(req.get("action", "")).strip().lower()
        if act in ("check_gcode", "set_gcode"):
            return self._gcode_edit(act, req)
        with self._lock:
            before = self.edit_version()
            self._kept_at = -math.inf
            self._kept_back()                              # (what was loaded before it)
            res = self._edit_action(req)
            if self.edit_version() != before:
                self._kept_at = -math.inf
                self._edit_ver = self.backend.program_version()
            return res

    # ---- a plain G-code program as text. The file is the program: what is saved is checked, written and loaded at once
    @staticmethod
    def _same_lines(a: str, b: str) -> bool:
        return a.replace("\r\n", "\n").rstrip() == b.replace("\r\n", "\n").rstrip()

    def _gcode_edit(self, act: str, req: dict) -> dict:
        """check_gcode: what can't be read in the text, nothing changes. set_gcode: the text in the place of the loaded
        G-code program; refused (changed: true) when that is not the one it was typed over any more, and when
        LinuxCNC's own interpreter stops in it at a place where it did not stop before."""
        text, base, title = req.get("text"), str(req.get("base") or ""), str(req.get("title") or "")
        if not isinstance(text, str) or len(text) > PROGRAM_MOST or "\0" in text:
            return {"ok": False, "message": "The program is too long, or not text"}
        text = text.replace("\r\n", "\n")
        found = gcode_text.faults(text, set(self._tool_table()))
        if act == "check_gcode":
            return {"ok": True, "messages": found}
        if not text.strip():
            return {"ok": False, "message": "The program is empty"}
        if _looks_like_dp(text) and not _looks_like_dp(base):
            return {"ok": False, "message": "A comment of one letter or digit, such as (1), at the start makes this read as a conversational program: write a longer one", "messages": found}
        had = {ln.strip() for ln in base.split("\n")}
        lines = text.split("\n")
        new = [f for f in found if f["level"] == "error" and (f["line"] is None or lines[f["line"] - 1].strip() not in had)]
        # (not under the lock: it takes a moment, and jogging is watched over meanwhile)
        said, note = gcode_text.machine_check(text, self.backend.tool_table_path, changed_from=base), ""
        # with nobody to ask, what can't be read here is not saved, when it is new
        bad = next((f for f in new if said is None or f.get("always")), None)
        if bad:
            return {"ok": False, "line": bad["line"], "message": f"Line {bad['line']}: {bad['text']}", "messages": found}
        if said is None:
            note = "LinuxCNC has not checked it here"
        elif not said["ok"]:
            was = gcode_text.machine_check(base, self.backend.tool_table_path) if base.strip() else None
            where = f"Line {said['line']}: " if said["line"] else ""
            # (a program from elsewhere is put right one thing after the other: it stops at the next one then, a line that was there before)
            mends = req.get("mends") is True and bool(was) and not was["ok"] and (not said["source"] or said["source"] in had)
            if not was or was["ok"] or ((was["text"], was["source"]) != (said["text"], said["source"]) and not mends):
                return {"ok": False, "line": said["line"], "message": f"{where}LinuxCNC says: {said['text']}", "messages": found}
            note = f"{'' if mends else 'as before, '}LinuxCNC's check stops at {where or said['source']}{said['text']}"
        with self._lock:
            info = self.backend.program_info()
            source = str(info.get("source_text") or "")
            if info.get("is_dp"):
                return {"ok": False, "changed": True, "message": "A conversational program is loaded now: its G-code is made from it"}
            p = self._catalog_file(title)
            if str(info.get("title") or "") != title or not self._same_lines(source, base):
                return {"ok": False, "changed": True, "message": "The program was changed or another one opened: the text was typed for the one before"}
            if self.core._program_edit_inhibited():
                return {"ok": False, "message": "Program input is inhibited (PI1): set PI0 under SET UP on the full page (current.html) to edit"}
            st = self.backend.poll()
            if not self._machine_idle(st):
                return {"ok": False, "message": f"The machine is {st.interp_state.lower()}: save it when that has ended"}
            folder, old, side = Path(self.backend.program_dir), None, None
            if p is not None:
                old, side = p.read_bytes(), p.with_name(f"{p.stem}.cad.json")
                if not self._same_lines(old.decode("utf-8", errors="replace"), base):
                    return {"ok": False, "changed": True, "message": f"{p.name} was changed on the disk since: open it again"}
            body, lost = gcode_text.as_bytes(text, old or b"")
            if lost:
                return {"ok": False, "line": lost, "message": f"Line {lost}: it has a character this file is not written in. Take that out, or write the line anew"}
            # an example stays as it is, and so does a file of another folder: a copy goes into the list
            if p is None or p.parent != folder or self._file_origin(p).get("example"):
                stem = re.sub(r"[^A-Za-z0-9_-]+", "_", Path(title).stem).strip("_")[:36] or "PROGRAM"
                taken = {q.stem.lower() for q in self.backend.list_catalog()}
                new = next(n for n in [stem, *(f"{stem}_{i}" for i in range(2, 1000))] if n.lower() not in taken)
                target, old = folder / f"{new}{Path(title).suffix or '.ngc'}", None
                folder.mkdir(parents=True, exist_ok=True)
                if side is not None and side.is_file():
                    raw = json.loads(side.read_text(encoding="utf-8"))
                    raw.pop("example", None)
                    self._put(target.with_name(f"{new}.cad.json"), json.dumps(raw, indent=1).encode("utf-8"))
                    copy_drawings(side, target.with_name(f"{new}.cad.json"))
            else:
                target = p
                self.states.before(p)
            self._put(target, body)
            ok, msg = self._load_catalog_file(target, keep=False)
            if not ok or self.backend.program_info().get("is_dp"):
                if old is not None:
                    self._put(target, old)
                else:
                    target.unlink(missing_ok=True)
                if ok and p is not None:             # it was read as something else: the one from before goes back into the machine
                    self._load_catalog_file(p)
                    msg = "it reads as a conversational program"
                return {"ok": False, "message": f"It could not be loaded, and nothing was changed: {msg}"}
            self.states.after(target, "hand")
            return {"ok": True, "message": f"Saved {target.name}" + (f" ({note})" if note else ""), "name": target.name}

    def _edit_action(self, req: dict) -> dict:
        act = str(req.get("action", "")).strip().lower()
        core = self.core
        seq = str(req.get("seq", "") or "").strip()
        eid = str(req.get("event_id", "") or "").strip().upper()
        fields = {str(k).upper()[:1]: str(v).strip() for k, v in (req.get("fields") or {}).items()}
        with self._lock:
            snap = core.program_blocks_snapshot()
            if act == "preview":
                return self._preview_edit_draft(req, snap)
            if act in ("check_text", "set_text"):
                return self._edit_text(act, req, snap)
            blocks = snap["blocks"]
            plain = [{"event_id": b["event_id"], "fields": dict(b["fields"]), "seq": b["seq"]} for b in blocks]
            pos = next((i for i, b in enumerate(blocks) if b["seq"] == seq), None)
            common = {"focus_crt": False, "source": "editor"}
            if act == "update":
                if pos is None:
                    return self._edit_reply({"ok": False, "message": f"Block N{seq} not found"})
                if blocks[pos]["event_id"] == eid:
                    full = {k: "" for k in blocks[pos]["fields"]}       # "" removes a word
                    full.update(fields)
                    if {k: v for k, v in full.items() if v} == blocks[pos]["fields"]:
                        return self._edit_reply({"ok": True, "message": "No change", "seq": seq})
                    res = core.apply_program_edit("edit", target_seq=seq, fields=full, **common)
                else:                                                  # event type changed
                    plain[pos] = {"event_id": eid, "fields": {k: v for k, v in fields.items() if v}, "seq": seq}
                    res = core.apply_program_edit("replace_all", blocks=plain, **common)
                    res["seq"] = seq
            elif act == "insert":
                before_seq = str(req.get("before_seq") or "").strip()
                if before_seq:
                    bpos = next((i for i, b in enumerate(blocks) if b["seq"] == before_seq), None)
                    if bpos is not None and bpos == 0:
                        if eid not in AUTH_EVENT_BY_ID:
                            return self._edit_reply({"ok": False, "message": f"Unknown ConvoMill event '{eid}'"})
                        first_num = _parse_dp_float(blocks[0]["seq"]) or 1.0
                        if first_num > 1.0 + 1e-6:
                            new_seq = "1"
                        else:
                            new_seq = f"{0.5 * first_num:.3f}".rstrip("0").rstrip(".") or "0.5"
                        clean_f = {k: v for k, v in fields.items() if v}
                        plain.insert(0, {"event_id": eid, "fields": clean_f, "seq": new_seq})
                        res = core.apply_program_edit("replace_all", blocks=plain, **common)
                        res["seq"] = new_seq
                        res["message"] = f"Added N{new_seq}({eid})"
                    elif bpos is not None and bpos > 0:
                        res = core.apply_program_edit("insert", event_id=eid, fields=fields, after_seq=blocks[bpos - 1]["seq"], **common)
                    else:
                        after = str(req.get("after_seq") or "end")
                        res = core.apply_program_edit("insert", event_id=eid, fields=fields, after_seq=after, **common)
                else:
                    after = str(req.get("after_seq") or "end")
                    res = core.apply_program_edit("insert", event_id=eid, fields=fields, after_seq=after, **common)
            elif act == "delete":
                res = core.apply_program_edit("delete", target_seq=seq, **common)
            elif act == "move":
                if pos is None:
                    return self._edit_reply({"ok": False, "message": f"Block N{seq} not found"})
                before_seq = str(req.get("before_seq") or "").strip()
                after_seq = str(req.get("after_seq") or "").strip()
                to_index = req.get("to_index")
                if before_seq or after_seq or to_index is not None:
                    orig_seqs = [b["seq"] for b in plain]
                    if before_seq == seq or after_seq == seq:
                        return self._edit_reply({"ok": True, "message": "No change", "seq": seq})
                    item = plain.pop(pos)
                    if before_seq:
                        tpos = next((i for i, b in enumerate(plain) if b["seq"] == before_seq), None)
                        if tpos is None:
                            return self._edit_reply({"ok": False, "message": f"Block N{before_seq} not found"})
                        plain.insert(tpos, item)
                        move_msg = f"Moved N{seq} before N{before_seq}"
                    elif after_seq:
                        tpos = next((i for i, b in enumerate(plain) if b["seq"] == after_seq), None)
                        if tpos is None:
                            return self._edit_reply({"ok": False, "message": f"Block N{after_seq} not found"})
                        plain.insert(tpos + 1, item)
                        move_msg = f"Moved N{seq} after N{after_seq}"
                    else:
                        try:
                            idx = int(to_index)
                        except (TypeError, ValueError):
                            return self._edit_reply({"ok": False, "message": "Invalid target index"})
                        idx = max(0, min(len(plain), idx))
                        plain.insert(idx, item)
                        move_msg = f"Moved N{seq} to row {idx + 1}"
                    if [b["seq"] for b in plain] == orig_seqs:
                        return self._edit_reply({"ok": True, "message": "No change", "seq": seq})
                    res = core.apply_program_edit("replace_all", blocks=plain, **common)
                    res["seq"] = seq
                    if res.get("ok"):
                        res["message"] = move_msg
                else:
                    step = -1 if int(req.get("dir", 1)) < 0 else 1
                    if not (0 <= pos + step < len(plain)):
                        return self._edit_reply({"ok": False, "message": "Cannot move further"})
                    plain[pos], plain[pos + step] = plain[pos + step], plain[pos]
                    res = core.apply_program_edit("replace_all", blocks=plain, **common)
                    res["seq"] = seq
            elif act == "renumber":
                res = core.apply_program_edit("renumber", **common)
            elif act == "undo":
                res = core.undo_program_edit()
            elif act == "rename":
                name = re.sub(r"[^A-Z0-9_-]", "", str(req.get("name", "")).upper())[:8]
                if not name:
                    return self._edit_reply({"ok": False, "message": "Program names use A-Z, 0-9, - and _ (8 max)"})
                res = core.apply_program_edit("replace_all", blocks=plain, prog_name=name, **common)
                res["message"] = f"Program renamed {name}"
            elif act == "new":
                name = re.sub(r"[^A-Z0-9_-]", "", str(req.get("name", "")).upper())[:8] or "NEW"
                self._opened_file = ""
                cur_units = self._units()
                first_tool = self._starter_tool()
                z_clear = "2.5" if cur_units == "mm" else "0.1"
                feed_val = "300.0" if cur_units == "mm" else "12.0"
                starter = [
                    {"event_id": "T", "fields": {"T": "NEW PART"}, "seq": "1"},
                    {"event_id": "9", "fields": {"T": str(first_tool) * (2 if int(first_tool) > 99 else 1), "S": "1200", "M": "3"}, "seq": "2"},
                    {"event_id": "0", "fields": {"X": "0.0", "Y": "0.0", "Z": z_clear, "F": feed_val, "G": "0"}, "seq": "3"},
                    {"event_id": "9", "fields": {"M": "5"}, "seq": "4"},
                    {"event_id": "9", "fields": {"M": "30"}, "seq": "5"},
                ]
                res = core.apply_program_edit("replace_all", blocks=starter, prog_name=name, units=cur_units, **common)
                res["message"] = f"New program {name} (UNDO brings the old one back)"
                if res.get("ok"):
                    if not self._machine_idle(self.backend.poll()):
                        self._pending_load = True
                    prog = self.program_dict()
                    res["program"] = prog
                    res["result"] = prog["result"]
                    return self._edit_reply(res)
            elif act == "save":
                res = self._save_program(bool(req.get("overwrite")))
            else:
                res = {"ok": False, "message": f"unknown editor action '{act}'"}
            if res.get("ok") and act != "save" and not self._machine_idle(self.backend.poll()):
                self._pending_load = True   # the core only reloads LinuxCNC when idle; finish it later
            return self._edit_reply(res)

    def _edit_reply(self, res: dict) -> dict:
        out = {
            k: res.get(k)
            for k in ("ok", "message", "seq", "missing_fields", "errors", "warnings", "exists", "program", "result", "changed")
            if k in res
        }
        out["ok"] = bool(res.get("ok"))
        out["editor"] = self.editor_dict()
        return out

    # ------------------------------------------------------------------ PROG 2: the program as text
    _TEXT_END = ("E", "E$", "E#", "END", "END$", "END#", "%")
    # typed as on the control: [/][N12] then the event code (a digit, or C E S P R T G M with a
    # space after it) and its words, e.g. "3 X2 Y1.5 Z-.1", "N12 0 X1 Y1", "T NEW PART"
    _TEXT_EIA_RE = re.compile(r"^\s*(?:(?:[A-Z]\s*[+-]?(?:\d+\.?\d*|\.\d+)|\([^)]*\))\s*)+$", re.I)
    _TEXT_SHORT_RE = re.compile(r"^(?:/\s*)?(?:N\s*(?:\d+(?:\.\d*)?|\.\d+)\s*)?(?:[0-9]|[CESPRTGM](?=\s))")

    def _parse_program_text(self, text: str) -> dict:
        """PROG 2's text -> {"name", "items": [(text_line, ProgBlock)], "errors": [{"line", "text"}]}.
        Lines: the (NAME) line, one event per line (as the editor writes it, or typed short as above),
        EIA lines, blank lines and END (both skipped). A line typed without N gets one between its
        neighbours, as an inserted event does."""
        name = None
        items: list[tuple[int, ProgBlock]] = []
        errors: list[dict] = []
        # a line that stands in the program as it is stays what it is there, whether or not it could be typed
        mine: dict[str, list[ProgBlock]] = {}
        with self.core._lock:
            own_name = str(self.core.prog_name or "").upper()
            for k, b in enumerate(self.core.prog_blocks):
                keep = copy.deepcopy(b)
                keep.seq = b.seq if b.event_id == "E" and b.seq is None else format_block_seq(b, k)
                mine.setdefault(b.format(k + 1).strip(), []).append(keep)
        for i, raw in enumerate(str(text or "").replace("\r\n", "\n").split("\n"), start=1):
            s = raw.strip()
            if not s or s.upper() in self._TEXT_END:
                continue
            m = re.match(r"^\(\s*([^)]*?)\s*\)\s*[$#]?$", s)
            if name is None and not items and m and (m.group(1).upper() == own_name or not re.fullmatch(r"[0-9CESPRTGMX]\s*/?", m.group(1), re.I)):
                name = re.sub(r"[^A-Z0-9_-]", "", m.group(1).upper())[:8] or None
                if name is None:
                    errors.append({"line": i, "text": "Program names use A-Z, 0-9, - and _ (8 max)"})
                continue
            if mine.get(s):
                items.append((i, mine[s].pop(0)))
                continue
            u = s.upper()
            # T HELLO, typed short: a text has no words that could be read as such
            t = re.match(r"^(/?)\s*(?:N\s*(\d+(?:\.\d*)?|\.\d+)\s*)?T\s+(.*?)\s*[$#]?$", u)
            if t:
                blk = _parse_single_dp_line(f"{t.group(1)}N{t.group(2) or 1}(T){t.group(3)}$")
                if blk is not None:
                    if t.group(2) is None:
                        blk.seq = None
                    items.append((i, blk))
                    continue
            if self._TEXT_SHORT_RE.match(u) and not re.match(r"^(?:/\s*)?(?:N\s*[\d.]+\s*)?[(<]", u):
                has_n = re.match(r"^(?:/\s*)?N\s*[\d.]", u) is not None
                blk, err = self._parse_preview_dp_line(u, "1")
                if blk is not None and not has_n:
                    blk.seq = None
            else:
                blk = _parse_single_dp_line(u)
                if blk is not None and blk.event_id == "E" and not self._TEXT_EIA_RE.match(str(blk.fields.get("E", ""))):
                    blk = None                                  # "FOO BAR" is not an EIA line
                err = "" if blk is not None else "Can't read this line: start with the event number (e.g. 3 X2 Y1.5)"
            if blk is None:
                errors.append({"line": i, "text": err or "Can't read this line"})
                continue
            if blk.event_id != "E" and blk.event_id not in AUTH_EVENT_BY_ID:
                errors.append({"line": i, "text": f"{blk.event_id} is not an event type"})
                continue
            items.append((i, blk))
        self._fill_text_seqs([b for _, b in items])
        return {"name": name, "items": items, "errors": errors}

    @staticmethod
    def _fill_text_seqs(blocks: list[ProgBlock]) -> None:
        def num(b):
            try:
                return float(str(b.seq))
            except (TypeError, ValueError):
                return None
        prev = 0.0
        for i, b in enumerate(blocks):
            if b.event_id == "E":
                continue                                        # an EIA line keeps its own text
            if b.seq is None or str(b.seq).strip() == "":
                nxt = next((num(x) for x in blocks[i + 1:] if num(x) is not None), None)
                if nxt is None or nxt - prev > 1.0 + 1e-6 or nxt <= prev:
                    b.seq = str(int(math.floor(prev)) + 1)
                else:
                    b.seq = f"{0.5 * (prev + nxt):.3f}".rstrip("0").rstrip(".")
            n = num(b)
            if n is not None:
                prev = n

    def _edit_text(self, act: str, req: dict, snap: dict) -> dict:
        """check_text: what the text would be (messages per text line, the drawing), nothing changes.
        set_text: replace the program with the text (refused while any line can't be read). "base": the program's
        text that it was typed over; when the program is not that any more, it is refused with changed: true."""
        core = self.core
        with core._lock:
            now = core._current_dp_text()
        if act == "set_text" and isinstance(req.get("base"), str):
            def lines_of(text: str) -> list[str]:
                return [ln.strip() for ln in text.replace("\r\n", "\n").split("\n") if ln.strip()]
            if lines_of(req["base"]) != lines_of(now) or ("over" in req and str(req["over"] or "") != self._over()):
                return self._edit_reply({"ok": False, "changed": True, "message": "The program was changed or another one opened: the text was typed for the one before"})
        parsed = self._parse_program_text(str(req.get("text", "")))
        name = parsed["name"] or snap["prog_name"]
        units = str(snap.get("units") or self._units())
        blocks = [b for _, b in parsed["items"]]
        line_of_seq = {format_block_seq(b, k): ln for k, (ln, b) in enumerate(parsed["items"]) if b.event_id != "E"}
        line_of_canon = {k + 2: ln for k, (ln, _b) in enumerate(parsed["items"])}   # line 1 is the (NAME)
        if act == "set_text":
            if core._program_edit_inhibited():
                return self._edit_reply({"ok": False, "message": "Program input is inhibited (PI1): set PI0 on the SET UP page to edit."})
            if parsed["errors"]:
                e = parsed["errors"][0]
                return self._edit_reply({"ok": False, "message": f"Line {e['line']}: {e['text']}", "errors": parsed["errors"]})
            if not blocks:
                return self._edit_reply({"ok": False, "message": "The program has no events"})
            new_text = build_dp_program(name, [b.format(k + 1) for k, b in enumerate(blocks)], include_end=True)
            if new_text.strip() == now.strip():
                return self._edit_reply({"ok": True, "message": "No change"})
            res = core.apply_program_edit("replace_all", blocks=blocks, prog_name=name, focus_crt=False, source="editor", expect_text=now)
            if res.get("ok"):
                res["message"] = f"Applied {len(blocks)} lines to {name}"
                if not self._machine_idle(self.backend.poll()):
                    self._pending_load = True
            return self._edit_reply(res)
        # check_text
        messages = [{"line": e["line"], "level": "error", "text": e["text"]} for e in parsed["errors"]]
        if not blocks and not parsed["errors"]:
            messages.append({"line": None, "level": "error", "text": "The program has no events"})
        dp_text = build_dp_program(name, [b.format(k + 1) for k, b in enumerate(blocks)], include_end=True) if blocks else ""
        valid = False
        bad: set[str] = set()
        if blocks:
            res = validate_dp_program(dp_text, units=units, name=f"{name}.DP", extra_offsets=core._loaded_extra_offsets)
            valid = bool(res.ok) and not parsed["errors"]
            for level, msgs in (("error", getattr(res, "errors", [])), ("warning", getattr(res, "warnings", []))):
                for msg in msgs:
                    m = re.search(r"\(N([0-9.]+)\):\s*(.*)", str(msg))
                    m2 = re.match(r"^line (\d+):\s*(.*)", str(msg))
                    if m and m.group(1) in line_of_seq:
                        messages.append({"line": line_of_seq[m.group(1)], "level": level, "text": m.group(2)})
                        if level == "error":
                            bad.add(m.group(1))
                    elif m2 and int(m2.group(1)) in line_of_canon:
                        messages.append({"line": line_of_canon[int(m2.group(1))], "level": level, "text": m2.group(2)})
                    else:
                        messages.append({"line": None, "level": level, "text": str(msg)})
        preview = None
        if blocks and req.get("draw", True):
            # drawn without the lines that have errors, so the rest shows while one is being typed
            err_lines = {m["line"] for m in messages if m["level"] == "error" and m["line"] is not None}
            rows = [{"seq": format_block_seq(b, k), "event_id": b.event_id, "fields": dict(b.fields), "line": b.format(k + 1)}
                    for k, (ln, b) in enumerate(parsed["items"]) if ln not in err_lines]
            preview = self._preview_dp_blocks(name, rows, units, set()) if rows else None
        return {"ok": True, "valid": valid, "name": name, "messages": messages, "text": dp_text,
                "seq_of_line": {str(ln): format_block_seq(b, k) for k, (ln, b) in enumerate(parsed["items"]) if b.event_id != "E"},
                "preview": preview}

    def _save_program(self, overwrite: bool) -> dict:
        core = self.core
        with core._lock:
            name = core.prog_name or "P0000001"
            text = core._current_dp_text()
        folder = Path(getattr(self.backend, "program_dir", None) or Path.home() / "convomill-programs")
        target = folder / f"{name}.DP"
        # NAME.dp, as the part page and the assistant write it, is the same program: two would hide each other
        target = next((p for p in sorted(folder.glob("*")) if p.name.lower() == target.name.lower()), target) if folder.is_dir() else target
        name = target.stem
        if target.exists() and not overwrite:
            return {"ok": False, "exists": True, "message": f"{target.name} already exists in the catalog"}
        folder.mkdir(parents=True, exist_ok=True)
        _, opened = self._part_path()
        self.states.before(target if target.exists() else None)
        target.write_text(text if text.endswith("\n") else text + "\n", encoding="utf-8")
        side = target.with_name(f"{name}.cad.json")
        if opened and opened.is_file() and not any(f.name.lower() == side.name.lower() for f in folder.glob("*.cad.json")):
            shutil.copyfile(opened, side)       # its workpiece and part go with it
            copy_drawings(opened, side)
        self.states.after(target, "hand")
        return {"ok": True, "message": f"Saved {target.name} to the catalog"}

    # ------------------------------------------------------------------ catalog
    # The same files the keypad's CATALOG mode shows (backend.list_catalog: the program folder of
    # the machine config, plus the assistant's folder). Preview translates a file without loading
    # it; LOAD / EDIT put it in the machine (only when idle); DELETE moves it to .deleted/.
    _summary_cache: dict = {}
    _preview_cache: dict = {}
    _previews = threading.Lock()         # one G-code preview at a time, beside the console's own lock

    def _read_ahead(self, name: str) -> None:
        """Read a long G-code program that is to be opened, before the console's lock is taken for it: the machine's state goes on meanwhile. It is
        only read: whether it may be opened is decided with the lock, as ever."""
        try:
            p = self._catalog_path(name)
            if p is None or p.suffix.lower() == ".dp" or p.stat().st_size < 100_000 or not self._machine_idle(self.backend.poll()):
                return
            text = p.read_text(encoding="utf-8", errors="replace")          # (as load_program_file() does)
        except OSError:
            return
        with many_objects():
            self.backend.read_ahead(text)
        program_stops(text)
        program_mark(text, False)

    def _load_catalog_file(self, p: Path, keep: bool = True) -> tuple[bool, str]:
        """Load a catalog program into the machine and the core. keep: it was opened as it is: that is a state of it, when it is another one than was known"""
        ok, msg = self.backend.load_program_file(p)
        if ok:
            if keep:
                self.states.opened(p)
            self._opened_file = p.name
            self._from = self._again = None               # opened: it starts from the beginning
            self._ai_cad_preview = None
            self.core.reset_dry_run()
            self.core.sync_from_backend_program()
            info = self.backend.program_info()
            self._prog_key = (self.backend.program_version(), str(info.get("ngc_path") or ""), str(info.get("title") or ""))
            self._pending_load = False
        return bool(ok), msg

    def _catalog_path(self, name: str) -> Path | None:
        for p in self.backend.list_catalog():
            if p.name == name:
                return p
        return None

    @staticmethod
    def _file_summary(p: Path) -> dict:
        st = p.stat()
        key = (str(p), st.st_mtime_ns, st.st_size)
        hit = WebConsole._summary_cache.get(key)
        if hit:
            return hit
        try:
            text = p.read_text(encoding="utf-8", errors="replace")[:400_000]
        except OSError:
            text = ""
        lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
        is_dp = p.suffix.lower() == ".dp"
        title = ""
        if is_dp:
            count = sum(1 for ln in lines if re.match(r"^(?:/\s*)?N[\d.]+\(", ln, re.I))
            m = next((re.match(r"^N[\d.]+\(T\)(.*?)\$?$", ln, re.I) for ln in lines if re.match(r"^N[\d.]+\(T\)", ln, re.I)), None)
            title = m.group(1).strip() if m else ""
            if not title:
                for ln in lines:
                    blk = _parse_single_dp_line(ln)
                    if blk and blk.event_id == "X":
                        cyc = _x_cycle_for_fields(blk.fields)
                        if cyc is not None:
                            title = f"X{cyc.g} {cyc.name}"
                            break
        else:
            count = sum(1 for ln in lines if not ln.startswith(("(", ";", "%")))
            m = next((re.match(r"^\((.*)\)$", ln) for ln in lines if re.match(r"^\(.*\)$", ln)), None)
            title = m.group(1).strip() if m else ""
        out = {"count": count, "title": title[:80]}
        WebConsole._summary_cache[key] = out
        return out

    _origin_cache: dict = {}

    @staticmethod
    def _file_origin(p: Path) -> dict:
        side = p.with_name(f"{p.stem}.cad.json")
        try:
            st = side.stat()
            key = (str(side), st.st_mtime_ns, st.st_size, *(drawing_file(side, kind).is_file() for kind in DRAWINGS))
        except OSError:
            return design_origin({}, None)
        if key not in WebConsole._origin_cache:
            try:
                raw = json.loads(side.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                raw = {}
            WebConsole._origin_cache[key] = design_origin(raw if isinstance(raw, dict) else {}, side)
        return WebConsole._origin_cache[key]

    def _changed_at(self, p: Path, st: os.stat_result) -> dict:
        """{"changed": seconds since 1970}: when somebody's own program, or the part and the block that are kept beside it, was written last, or sizes and the like were saved for it that are not made yet.
        {} for what came with the page (an update writes it anew), and where nobody knows: the copy in the browser gives a file that it has no date for the year 1970"""
        if program_list.mark(p.name) in self._came:
            return {}
        try:
            at = max(st.st_mtime, p.with_name(f"{p.stem}.cad.json").stat().st_mtime)
        except OSError:
            at = st.st_mtime
        at = max(at if st.st_mtime > 86400 * 365 else 0, self.states.kept.saved_at(p.stem))
        return {"changed": int(at)} if at else {}

    def catalog_list(self) -> dict:
        items = []
        for p in self.backend.list_catalog():
            try:
                st = p.stat()
            except OSError:
                continue
            items.append({
                "name": p.name, "kind": "dp" if p.suffix.lower() == ".dp" else "ngc",
                "size": st.st_size, "mtime": int(st.st_mtime), "folder": str(p.parent), **self._changed_at(p, st),
                **self._file_summary(p), "origin": self._file_origin(p), "small": self.small.listed(p), **({"came": True} if program_list.mark(p.name) in self._came else {}), **({"history": self.states.listed(p.stem)} if self.states.on else {}),
            })
        info = self.backend.program_info()
        return {"folder": str(self.backend.program_dir), "loaded": str(info.get("title") or ""), "items": items}

    def catalog_preview(self, name: str, cuts: bool = False) -> dict:
        p = self._catalog_path(name)
        if p is None:
            return {"ok": False, "error": f"{name} is not in the library"}
        return self.preview_file(p, cuts)

    def preview_file(self, p: Path, cuts: bool = False) -> dict:
        """A program file's listing and moves, wherever it is (one of an earlier state is in no list). cuts: as /api/program has it, with "kept", what
        is kept of its part: a price asks which cut makes which of its lines (sideWork() in next_price.js). For nobody else, as it is more to send"""
        st = p.stat()
        side = p.with_name(f"{p.stem}.cad.json")
        key = (str(p), st.st_mtime_ns, st.st_size, side.stat().st_mtime_ns if side.is_file() else 0, self.tools_version())
        found, more = WebConsole._preview_cache.get(key) or (None, None)
        if found is None:
            res = self.backend.preview_program_file(p)
            gcode = str(res.get("gcode") or "")
            changes = tool_changes(gcode)
            pv = _segments_result(res.get("segments") or [], changes=changes, gcode=gcode, max_ips=max_linear_ips(getattr(self.backend, "ini_path", None)))         # (as program_moves() has it: the same minutes)
            segs = pv["segments"]
            try:
                written = p.read_text(encoding="utf-8", errors="replace")
            except OSError:
                written = ""
            lines = written.splitlines()[:2000]
            try:
                made = json.loads(side.read_text(encoding="utf-8")) if side.is_file() else {}
            except (OSError, ValueError):
                made = {}
            is_dp = p.suffix.lower() == ".dp"
            whole = (made.get("part_cuts") or {}).get("whole") if isinstance(made, dict) and isinstance(made.get("part_cuts"), dict) and "(HOLDING " in gcode else None     # (how its holdings lie to each other: planner/read-program/whole_view.js)
            line_events = {}
            if is_dp:
                for ln_no, text in enumerate(lines, start=1):
                    blk = _parse_single_dp_line(text)
                    if not blk:
                        continue
                    spec = AUTH_EVENT_BY_ID.get(blk.event_id)
                    cyc = _x_cycle_for_fields(blk.fields) if blk.event_id == "X" else None
                    ev_obj = {
                        "seq": blk.seq or str(ln_no),
                        "event": blk.event_id,
                        "title": f"X{cyc.g} {cyc.name}" if cyc is not None else (spec.screen_title if spec else f"EVENT {blk.event_id}"),
                    }
                    if blk.event_id == "X":
                        ev_obj["cycle_g"] = cyc.g if cyc is not None else None
                        ev_obj["cycle_name"] = cyc.name if cyc is not None else None
                        ev_obj["cycle_label"] = f"X{cyc.g} {cyc.name}" if cyc is not None else None
                    line_events[ln_no] = ev_obj
            table = self._tool_table()
            tool_profiles = self._infer_profiles_for_gcode(gcode)
            margin = max([table.get(t, 0.0) for _, t in changes] or [0.0]) / 2
            units = "mm" if str(res.get("units") or "inch").lower().startswith("mm") else "inch"
            workpiece = workpiece_for(res.get("cad"), segs, margin)
            bounds = pv["bounds"]
            if workpiece and bounds:
                bounds = {
                    "min": [min(a, b) for a, b in zip(bounds["min"], workpiece["min"])],
                    "max": [max(a, b) for a, b in zip(bounds["max"], workpiece["max"])],
                }
            found = {
                "ok": bool(res.get("ok")), "error": str(res.get("error") or ""), "name": p.name,
                "kind": "dp" if is_dp else "ngc", "lines": lines,
                "workpiece": workpiece, "units": units, "tool_changes": changes, "tool_table": table,
                "tool_profiles": tool_profiles,
                "result": {"segments": segs, "bounds": bounds},
                "titles": {e["id"]: e["title"] for e in EVENT_SPECS},
                "cycles": {str(c.g): c.name for c in ext_cycles.EXT_CYCLES},
                "events": line_events,
                "notes": self._notes(made if isinstance(made, dict) else {}),
                **({"whole": whole, "gcode": gcode} if isinstance(whole, dict) else {}),
            }
            more = self._cuts_of(made, written, is_dp, gcode, res.get("source_map") or {})
            WebConsole._preview_cache = {key: (found, more)}
        return {**found, **more} if cuts else found

    @staticmethod
    def _cuts_of(made, text: str, is_dp: bool, gcode: str, source_map: dict) -> dict:
        """What a preview has besides for a price: {gcode, is_dp, lines, events, dp_to_ngc: as in program_dict(), kept: {cuts, whole, material: what its part was planned with, mark: of its text, as in the log of runs}}"""
        part, cam = ((made.get(k) if isinstance(made, dict) and isinstance(made.get(k), dict) else {}) for k in ("part_cuts", "part_cam"))
        lines = [ln.strip() for ln in text.splitlines() if ln.strip()] if is_dp else []          # (counted as the source map does it; those of G-code are in it)
        events: dict[int, dict] = {}
        dp_to_ngc: dict[int, list[int]] = {}
        for n, line in enumerate(lines, start=1):
            blk = _parse_single_dp_line(line)
            if blk:
                spec, cyc = AUTH_EVENT_BY_ID.get(blk.event_id), _x_cycle_for_fields(blk.fields) if blk.event_id == "X" else None
                events[n] = {"seq": blk.seq or str(n), "event": blk.event_id, "title": f"X{cyc.g} {cyc.name}" if cyc else spec.screen_title if spec else f"EVENT {blk.event_id}", "words": [[k, "", v] for k, v in blk.fields.items()],
                             **({"cycle_name": cyc.name} if cyc else {})}
        for ngc, dp in source_map.items():
            dp_to_ngc.setdefault(int(dp), []).append(int(ngc))
        kept = {"cuts": [{k: c[k] for k in ("title", "tool", "group", "rpm", "skip", "holding") if k in c} for c in part.get("cuts") or [] if isinstance(c, dict)], "whole": part.get("whole"), "material": str(cam.get("material") or ""),
                "mark": program_mark(text, is_dp)[:16] if text.strip() else ""}
        return {"gcode": gcode, "is_dp": is_dp, "lines": lines, "events": events, "dp_to_ngc": dp_to_ngc, "kept": kept}

    # after END, where nothing counts any more: how the program is read (saved by the page, see page.js)
    READ_WITH = re.compile(r"^\(READ WITH((?: --units (?:mm|inch)| --offset E\d{1,2}=[-\d.,]+)+)\)\s*$", re.M)

    def _add_file(self, name: str, text, units: str = "") -> dict:
        """A program file from the person's own computer, into the catalog. Nothing is loaded, and none that is there is replaced.
        units: "mm" or "inch", for a conversational one that does not say it ("ask": "units" in the answer)."""
        ext = Path(name).suffix.lower()
        if ext in FOREIGN_EXT:
            if isinstance(text, str) and not re.search(r"\b[GMXYZ][-+]?\.?\d", re.sub(r"\([^)]*\)", "", text), re.I):
                return {"ok": False, "message": f"There is no G-code in {Path(name).name}"}
            ext = ".ngc"
        if ext not in (".dp", ".ngc", ".nc", ".tap"):
            return {"ok": False, "message": f"{Path(name).name} is not a program (.dp, .ngc, .nc or .tap)"}
        if not isinstance(text, str) or not text.strip() or len(text) > PROGRAM_MOST or "\0" in text:
            return {"ok": False, "message": f"{Path(name).name} is empty, too big, or not text"}
        stem = re.sub(r"[^A-Za-z0-9_-]+", "_", Path(name).stem).strip("_")[:36] or "PROGRAM"
        text, args = text.replace("\r\n", "\n"), ""
        if ext == ".dp":
            said = self.READ_WITH.search(text)
            if said:
                args, text = said.group(1).strip(), self.READ_WITH.sub("", text).rstrip("\n") + "\n"
            elif units in ("mm", "inch"):
                args = f"--units {units}"
            elif not re.search(r"^\s*/?\s*N[\d.]+\(S\)[^$\n]*P\s*[01]\b|\bG2[01]\b", text, re.M | re.I) and "metric" not in stem.lower():
                return {"ok": False, "ask": "units", "message": f"{Path(name).name} does not say whether its numbers are inches or millimetres"}
        with self._lock:
            folder = Path(self.backend.program_dir)
            taken = {p.stem.lower() for p in self.backend.list_catalog()}
            taken |= {q.name.lower().split(".")[0] for q in folder.iterdir()} if folder.is_dir() else set()      # a part or arguments left behind, too
            new = next((n for n in [stem, *(f"{stem}_{i}" for i in range(2, 1000))] if n.lower() not in taken), None)
            if new is None:
                return {"ok": False, "message": f"There are too many programs called {stem}"}
            folder.mkdir(parents=True, exist_ok=True)
            # without a word about it, a name with "metric" in it is read as mm
            if args and (args != "--units inch" or "metric" in new.lower()):
                self._put(folder / f"{new}.args", (args + "\n").encode("utf-8"))
            self._put(folder / f"{new}{ext}", text.encode("utf-8"))
        return {"ok": True, "message": f"{new}{ext} is in the library", "name": f"{new}{ext}"}

    def catalog_pack(self, name: str) -> dict:
        """This program with its part, its drawing and those of its other sides as one file (part_pack.py)."""
        with self._lock:
            p = self._catalog_path(name)
            if p is None:
                return {"ok": False, "message": f"{name} is not in the library"}
            o = self._file_origin(p)
            first = str(o["based"] if o["other_side"] else p.stem).lower()
            kin = [q for q in self.backend.list_catalog() if q != p and (q.stem.lower() == first or (lambda w: w["other_side"] and w["based"].lower() == first)(self._file_origin(q)))]
            return {"ok": True, "name": f"{p.stem}.millpart", "file": part_pack.pack([p, *kin])}

    def _add_pack(self, text) -> dict:
        if not isinstance(text, str) or len(text) > 2 * part_pack.MOST:
            return {"ok": False, "message": "The file is empty or too big"}
        with self._lock:
            folder = Path(self.backend.program_dir)
            files = {p.stem.lower(): p for p in self.backend.list_catalog()}
            taken = set(files) | ({q.name.lower().split(".")[0] for q in folder.iterdir()} if folder.is_dir() else set())

            def there(stem):
                p = files.get(stem.lower())
                return {f.name[len(p.stem):].lower(): f.read_bytes() for f in (p, *(p.with_name(p.stem + e) for e in part_pack.BESIDE)) if f.is_file()} if p and p.stem == stem else None

            def free(stem):
                base = re.sub(r"[^A-Za-z0-9_-]+", "_", stem).strip("_")[:36] or "PART"
                new = next(n for n in (base, *(f"{base}_{i}" for i in range(2, 10_000))) if n.lower() not in taken)
                taken.add(new.lower())
                return new
            out, first, why = part_pack.unpack(text, there, free)
            if why:
                return {"ok": False, "message": why}
            folder.mkdir(parents=True, exist_ok=True)
            # the programs last: with a part whose files are all there already
            for n in sorted(out, key=lambda q: q.lower().endswith(part_pack.PROGRAMS)):
                self._put(folder / n, out[n])
        return {"ok": True, "message": f"{Path(first).stem} is in the library" if out else f"{Path(first).stem} is there already, just as it is", "name": first}

    @staticmethod
    def to_trash(p: Path) -> Path:
        trash = p.parent / ".deleted"
        trash.mkdir(exist_ok=True)
        stamp = time.strftime('%Y%m%d-%H%M%S')
        # the program and its companions (.cad.json workpiece, .args options) move together
        for f in [p] + [q for q in p.parent.iterdir() if q.is_file() and q != p and q.name.lower() in (f"{p.stem.lower()}.cad.json", f"{p.stem.lower()}.args", f"{p.stem.lower()}{PHOTOS}", f"{p.name.lower()}{SMALL}", *(f"{p.stem.lower()}.cad.{kind}" for kind in DRAWINGS))]:
            target = trash / f.name
            if target.exists():
                target = trash / f"{f.name}.{stamp}"
            f.rename(target)
        return trash

    def catalog_action(self, req: dict) -> dict:
        act = str(req.get("action", "")).strip().lower()
        name = str(req.get("name", ""))
        if act == "add":
            return self._add_file(name, req.get("text"), str(req.get("units") or ""))
        if act == "add_pack":
            return self._add_pack(req.get("text"))
        if act == "save_open":
            return self._save_open(str(req.get("name") or ""))
        if act == "small":
            with self._lock:
                return self.small.put(req)
        if act == "load":
            self._read_ahead(name)
        with self._lock:
            p = self._catalog_path(name)
            if p is None:
                return {"ok": False, "message": f"{name} is not in the library"}
            st = self.backend.poll()
            idle = self._machine_idle(st)
            if act in ("load", "edit"):
                if act == "edit" and p.suffix.lower() != ".dp":
                    return {"ok": False, "message": "Only ConvoMill (.DP) programs open in the editor; G-code can be loaded and run"}
                if not idle:
                    return {"ok": False, "message": f"The machine is {st.interp_state.lower()}: RESET before loading another program"}
                if act == "load" and req.get("ask_unsaved") is True and self._unsaved_edit():          # for a page that asks the person then
                    return {"ok": False, "unsaved": True, "message": "The program has changes that are not saved"}
                ok, msg = self._load_catalog_file(p)
                return {"ok": bool(ok), "message": f"Loaded {p.name}" if ok else (msg or "Load failed")}
            if act == "delete":
                loaded = str(self.backend.program_info().get("title") or "")
                if loaded == p.name and not idle:
                    return {"ok": False, "message": f"{p.name} is running: RESET first"}
                self.states.deleted(p)
                trash = self.to_trash(p)
                return {"ok": True, "message": f"Moved {p.name} to {trash.name}/ (recoverable)"}
            return {"ok": False, "message": f"unknown catalog action '{act}'"}

    # ------------------------------------------------------------------ tool table
    def tools_version(self, table_only: bool = False) -> int:
        """Another number when anything about the tools has changed; table_only: when the table's file has, which is what a program's moves are drawn by"""
        tbl = self.backend.tool_table_path
        try:
            st = tbl.stat()
            sig = f"{tbl}|{st.st_mtime_ns}|{st.st_size}|{st.st_ino}"
        except OSError:
            sig = f"{tbl}|missing"
        return zlib.crc32((sig if table_only else f"{sig}|{self._tools_rev}").encode("utf-8"))

    def tools_out(self) -> set[int]:
        """The tools of the table that this shop has not got: nothing is planned with them."""
        try:
            mine = json.loads(TOOLS_OUT_FILE.read_text(encoding="utf-8")).get(str(self.backend.tool_table_path.resolve()), [])
            return {int(t) for t in mine}
        except (OSError, ValueError, TypeError, AttributeError):
            return set()

    def mills_are(self) -> str:
        """What this shop says of its end mills whose words don't tell: "carbide", or "" (as high-speed steel)."""
        return "carbide" if self._shop("mills") == "carbide" else ""

    def _shop(self, what: str):
        """What was said of this shop on the Tools page: "mills" or "spindle"; None: nothing."""
        try:
            return json.loads(TOOLS_OUT_FILE.read_text(encoding="utf-8")).get(f"{self.backend.tool_table_path.resolve()}#{what}")
        except (OSError, ValueError, AttributeError):
            return None

    def _set_tools_out(self, out: set[int], **said) -> None:
        """Raises OSError when it can't be kept, or what is kept can't be read just now: written anew without it, the short list and all else would be gone"""
        try:
            kept = json.loads(TOOLS_OUT_FILE.read_text(encoding="utf-8"))
        except ValueError:                      # damaged: it is put aside, for whoever can still read something in it
            shutil.copy2(TOOLS_OUT_FILE, TOOLS_OUT_FILE.with_name(f"{TOOLS_OUT_FILE.name}.damaged-{time.strftime('%Y%m%d-%H%M%S')}"))
            kept = {}
        except FileNotFoundError:
            kept = {}
        kept = kept if isinstance(kept, dict) else {}
        kept[str(self.backend.tool_table_path.resolve())] = sorted(out)
        kept.update({f"{self.backend.tool_table_path.resolve()}#{what}": v for what, v in said.items()})
        TOOLS_OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
        new = TOOLS_OUT_FILE.with_suffix(".new")
        new.write_text(json.dumps(kept), encoding="utf-8")
        new.replace(TOOLS_OUT_FILE)
        self._tools_rev += 1

    @staticmethod
    def _tools_file() -> Path:
        return TOOLS_OUT_FILE

    def _tools_changed(self) -> str:
        """The tool table was written: what was worked out with the old one goes, and LinuxCNC reads it, now or when it is idle. -> what to say about that"""
        with self.backend._lock:
            self.backend._tool_tbl_cache = None
        WebConsole._preview_cache.clear()
        self._tools_rev += 1
        if not self._machine_idle(self.backend.poll()):
            self._pending_tool_reload = True
            return " (machine busy: will reload when idle)"
        self._pending_tool_reload = not self.backend.reload_tool_table()[0]
        return ". LinuxCNC has not read the table yet: it is asked again" if self._pending_tool_reload else ""

    def _program_tools(self) -> list[int]:
        gcode = str(self.backend.program_info().get("gcode") or "")
        return sorted({int(t) for _, t in tool_changes(gcode) if int(t) > 0})

    def tools_dict(self) -> dict:
        st = self.backend.poll()
        entries = sorted(self.backend.read_tool_table(), key=lambda e: int(e.tool))
        by_t = {int(e.tool): e for e in entries}
        prog_tools = self._program_tools()
        return {
            "tools": [
                {
                    "tool": int(e.tool),
                    "pocket": int(e.pocket),
                    "diameter": float(e.diameter),
                    "z_offset": float(e.z_offset),
                    "comment": str(e.comment or ""),
                    "profile": parse_tool_profile(str(e.comment or ""), float(e.diameter or 0.0)),
                }
                for e in entries
            ],
            "path": str(self.backend.tool_table_path),
            "units": "mm" if getattr(self.backend, "ini_is_metric", False) else "inch",
            "in_spindle": int(st.tool_in_spindle or 0),
            "program_tools": prog_tools,
            "missing_tools": [t for t in prog_tools if t not in by_t],
            "zero_dia_tools": [t for t in prog_tools if t in by_t and float(by_t[t].diameter) <= 0.0],
            "pending_reload": bool(self._pending_tool_reload),
            "version": self.tools_version(),
            "out": sorted(self.tools_out() & set(by_t)),
            "mills": self.mills_are(),
            "spindle": self.spindle(),
            "max_rpm": self._max_rpm(),
            "machine": self._machine(),
            "said": [k for k in ("change", "spindle", "force", "against", "vise", "coolant", "taps") if self._shop(k) not in (None, {})],         # (all else is assumed)
            **self.levels.says(),
        }

    @staticmethod
    def _kind(comment, d: float) -> tuple[str, str]:
        """A tool's shape and what it is for: a reamer, a tap and a face mill are as flat as an end mill, and not as long."""
        low, shape = str(comment or "").lower(), parse_tool_profile(str(comment or ""), d)["shape"]
        use = tool_use(low, shape)
        odd = re.search(r"ream|bor(?:e|ing)|face|shell|fly|round|key|saw|slitting|finder|probe|indicator|knurl|dovetail", low) if use == "other" else None
        return shape, odd[0] if odd else use

    @staticmethod
    def _same_kind(a: tuple[str, str], b: tuple[str, str]) -> bool:
        return a[0] == b[0] and (a[1] == b[1] or not a[1] or not b[1])          # (one whose words said nothing has only got its name)

    def _what_tools_are(self) -> dict[int, tuple[float, tuple[str, str]]]:
        return {int(e.tool): (float(e.diameter), self._kind(e.comment, float(e.diameter or 0.0))) for e in self.backend.read_tool_table()}

    def _forget_lengths(self, some) -> None:
        """What was measured under these numbers was measured with other tools"""
        st = self.backend.poll()
        k = self._tool_lengths(st)
        some = [t for t in some if t in k.tools]
        for t in some:
            k.forget(t)
        if some:
            self._save_lengths(st)

    def _forget_changed(self, was: dict[int, tuple[float, tuple[str, str]]], measured: bool = False) -> None:
        """A length that was measured holds for the tool that was measured, not for another one under its number. Nor do the minutes it
        has cut, unless it is the same cutter whose diameter was measured."""
        now = self._what_tools_are()
        gone = [t for t, (d, kind) in was.items() if t not in now or abs(now[t][0] - d) >= 5e-4 or not self._same_kind(now[t][1], kind)]
        self._forget_lengths(gone)
        if gone and not measured:
            try:
                self.costs.forget(gone)
            except OSError as e:
                print(f"[shop] T{gone} keep the prices of the old ones: {e}", file=sys.stderr)
        run = self.runs.open_run()
        used = {*self.facts.wear(self.runs.newest(), self.runs.sim), *(run["tools"] if run else ())}
        if not measured and used & set(gone):
            try:
                self.facts.begin(sorted(used & set(gone)), False, self.runs.last_id(), run)
                self.runs.version += 1
            except OSError as e:
                print(f"[shop] T{gone} go on with the minutes of the old ones: {e}", file=sys.stderr)

    @staticmethod
    def _pockets(rows: list[dict], some: list[dict], have: dict) -> None:
        """No pocket twice (a tool changer fetches by them): the one a tool table says, or the tool's number, else the next that is free."""
        mine = {v["tool"] for v in rows}
        full = {int(e.pocket) for n, e in have.items() if n not in mine} | {v["pocket"] for v in rows if v["tool"] in have}
        for v, q in zip(rows, some):
            if v["tool"] in have:
                continue
            said = q.get("pocket")
            p = next(p for p in (said if isinstance(said, int) and 0 < said < 1000 else 0, v["tool"], *range(1, 2000)) if p and p not in full)
            v["pocket"] = p
            full.add(p)

    def _bring_tools(self, some, only: bool) -> tuple[bool, str]:
        if not isinstance(some, list) or not 0 < len(some) <= 999:
            return False, "A list of 1 to 999 tools is needed"
        if not self._machine_idle(self.backend.poll()):
            return False, "A program is running: bring the tools in when it has ended"
        have = {int(e.tool): e for e in self.backend.read_tool_table()}
        rows, seen = [], set()
        for q in some:
            ok, err, v = tool_table_io.validate_tool_fields({k: q.get(k) for k in ("tool", "diameter", "comment")} if isinstance(q, dict) else {})
            if not ok or v["diameter"] <= 0 or v["tool"] in seen:
                return False, err or f"T{v['tool']} {'is in the list twice' if v['tool'] in seen else 'has no diameter'}"
            seen.add(v["tool"])
            was = have.get(v["tool"])
            if was is not None:
                v["pocket"] = int(was.pocket)
                # the length that was measured for the old one holds for the same tool only, and so do its other offsets
                v["anew"] = abs(float(was.diameter) - v["diameter"]) >= 5e-4 or not self._same_kind(self._kind(was.comment, v["diameter"]), self._kind(v["comment"], v["diameter"]))
                if not v["anew"]:
                    v["z_offset"] = float(was.z_offset)
            rows.append(v)
        self._pockets(rows, some, have)
        tbl = self.backend.tool_table_path
        try:
            kept = tbl.with_name(f"{tbl.name}.before-{time.strftime('%Y%m%d-%H%M%S')}") if tbl.is_file() else None
            if kept is not None:           # as it was, for whoever wants it back
                kept.write_bytes(tbl.read_bytes())
            ok, msg = tool_table_io.bring_tools(tbl, rows)
            try:
                self._set_tools_out(set(have) - seen if only else self.tools_out() - seen)
                self.levels.gone({v["tool"] for v in rows if v.get("anew")})       # (what was at hand was the old one)
            except OSError:                # all of it or nothing: the table as it was
                if kept is None:
                    tbl.unlink()
                else:
                    kept.replace(tbl.resolve())
                raise
        except OSError as e:
            return False, f"Not kept: {e}"
        return ok, msg

    def tools_action(self, req: dict) -> dict:
        act = str(req.get("action", "")).strip().lower()
        with self._lock:
            tbl = self.backend.tool_table_path
            if act in tool_levels.ACTIONS:         # what is at hand, in reserve, in the changer, and the library
                ok, msg, changed = self.levels.action(act, req)
                msg += self._tools_changed() if changed else ""
                return {"ok": ok, "message": msg, "tools": self.tools_dict()}
            if act == "mills":             # what the end mills that don't say it are made of
                if req.get("of") not in ("carbide", "hss"):
                    return {"ok": False, "message": "They are of carbide or of high-speed steel (hss)", "tools": self.tools_dict()}
                try:
                    self._set_tools_out(self.tools_out(), mills="carbide" if req["of"] == "carbide" else "")
                except OSError as e:
                    return {"ok": False, "message": f"Not kept: {e}", "tools": self.tools_dict()}
                return {"ok": True, "message": "", "tools": self.tools_dict()}
            if act == "spindle":           # {hp, full, low, top}; without them: what the machine's INI says again
                said = self._spindle(req) if any(req.get(q) for q in ("hp", "full", "low")) else {}
                if said is None:
                    return {"ok": False, "message": "The spindle: horsepower, and the speed at which its motor gives all of it, above the low gear's", "tools": self.tools_dict()}
                try:
                    self._set_tools_out(self.tools_out(), spindle=said)
                except OSError as e:
                    return {"ok": False, "message": f"Not kept: {e}", "tools": self.tools_dict()}
                return {"ok": True, "message": "", "tools": self.tools_dict()}
            if act == "mine":              # a speed for good: {tool, material, group, rpm, feed: so many times the planned ones, dia}, both 0: no more; or all of them, {"all": {...}}
                def said(key, v) -> bool:
                    return bool(re.fullmatch(r"\d{1,3} [a-z]{1,20} [a-z]{1,20}", key)) and isinstance(v, list) and len(v) == 3 and all(isinstance(q, (int, float)) and not isinstance(q, bool) and math.isfinite(q) for q in v) \
                        and all(q == 0 or 0.05 <= q <= 20 for q in v[:2]) and 0 < v[2] <= 20
                mine = self._shop("mine")
                mine = dict(mine) if isinstance(mine, dict) else {}
                if isinstance(req.get("all"), dict):
                    mine = {str(k): v for k, v in req["all"].items() if said(str(k), v)}
                else:
                    key, v = f"{req.get('tool')} {req.get('material')} {req.get('group')}", [req.get("rpm"), req.get("feed"), req.get("dia")]
                    if not said(key, v):
                        return {"ok": False, "message": "That speed can't be kept", "tools": self.tools_dict()}
                    mine.pop(key, None)
                    if any(v[:2]):
                        mine[key] = v
                try:
                    self._set_tools_out(self.tools_out(), mine=dict(list(mine.items())[-400:]))
                except OSError as e:
                    return {"ok": False, "message": f"Not kept: {e}", "tools": self.tools_dict()}
                return {"ok": True, "message": "", "tools": self.tools_dict()}
            if act == "coolant":           # what programs switch on while they cut
                if req.get("of") not in ("flood", "mist", "none"):
                    return {"ok": False, "message": "Coolant is flood, mist or none", "tools": self.tools_dict()}
                try:
                    self._set_tools_out(self.tools_out(), coolant=req["of"])
                except OSError as e:
                    return {"ok": False, "message": f"Not kept: {e}", "tools": self.tools_dict()}
                return {"ok": True, "message": "", "tools": self.tools_dict()}
            if act == "kind":              # what new programs are where nobody chose for the part: G-code, or conversational
                if req.get("kind") not in ("ngc", "dp"):
                    return {"ok": False, "message": "New programs are G-code or conversational", "tools": self.tools_dict()}
                try:
                    self._set_tools_out(self.tools_out(), kind=req["kind"])
                except OSError as e:
                    return {"ok": False, "message": f"Not kept: {e}", "tools": self.tools_dict()}
                return {"ok": True, "message": "", "tools": self.tools_dict()}
            if act == "taps":              # how threads are made where nobody says: milled, or tapped where there is a tap
                if not isinstance(req.get("on"), bool):
                    return {"ok": False, "message": "Threads are milled or tapped", "tools": self.tools_dict()}
                try:
                    self._set_tools_out(self.tools_out(), taps=req["on"])
                except OSError as e:
                    return {"ok": False, "message": f"Not kept: {e}", "tools": self.tools_dict()}
                return {"ok": True, "message": "", "tools": self.tools_dict()}
            if act == "against":           # the table's screws have play: all milling goes against the feed
                if not isinstance(req.get("on"), bool):
                    return {"ok": False, "message": "The screws have play, or they have none", "tools": self.tools_dict()}
                try:
                    self._set_tools_out(self.tools_out(), against=req["on"])
                except OSError as e:
                    return {"ok": False, "message": f"Not kept: {e}", "tools": self.tools_dict()}
                return {"ok": True, "message": "", "tools": self.tools_dict()}
            if act == "force":             # how hard the machine may cut: 1 as usual, less for a light one
                force = req.get("force")
                if not isinstance(force, (int, float)) or isinstance(force, bool) or not 0.3 <= force <= 2:
                    return {"ok": False, "message": "How hard it may cut is 0.3 to 2, 1 is as usual", "tools": self.tools_dict()}
                try:
                    self._set_tools_out(self.tools_out(), force=float(force))
                except OSError as e:
                    return {"ok": False, "message": f"Not kept: {e}", "tools": self.tools_dict()}
                return {"ok": True, "message": "", "tools": self.tools_dict()}
            if act == "vise":              # the vise: which side its stop is on, which jaw stands still, how far it opens, how wide and high its jaws are, its parallels
                vise = clean_vise(req.get("vise"))
                if isinstance(vise, str):
                    return {"ok": False, "message": vise, "tools": self.tools_dict()}
                try:
                    self._set_tools_out(self.tools_out(), vise=vise)
                except OSError as e:
                    return {"ok": False, "message": f"Not kept: {e}", "tools": self.tools_dict()}
                return {"ok": True, "message": "", "tools": self.tools_dict()}
            if act == "holder":            # what a tool sits in, or the spindle's nose; all: everything, as the online copy keeps it
                held = clean_holders(self._shop("holders"))
                if isinstance(req.get("all"), dict):
                    held = clean_holders(req["all"])
                elif "nose" in req:
                    if req["nose"] is not None and not clean_holders({"nose": req["nose"]}):
                        return {"ok": False, "message": "The spindle's nose: 0.5 to 20 in wide, and 0.2 to 40 in up", "tools": self.tools_dict()}
                    held = {**held, "nose": req["nose"]}
                else:
                    n, d = req.get("tool"), req.get("d")
                    if not isinstance(n, int) or isinstance(n, bool) or not 0 < n < 100000 or not isinstance(d, (int, float)) or (req.get("is") is not None and clean_holder(req["is"]) is None):
                        return {"ok": False, "message": "Its holder: type wide x high from the tool's end upwards, such as 1.34 x 0.95", "tools": self.tools_dict()}
                    some = {k: q for k, q in held.get("tools", {}).items() if k != str(n)}
                    held = {**held, "tools": {**some, str(n): {"d": d, "is": req["is"]}} if req.get("is") is not None else some}
                try:
                    self._set_tools_out(self.tools_out(), holders=clean_holders(held))
                except OSError as e:
                    return {"ok": False, "message": f"Not kept: {e}", "tools": self.tools_dict()}
                return {"ok": True, "message": "", "tools": self.tools_dict()}
            if act == "change":            # how long a tool change takes
                try:
                    minutes = float(req.get("minutes"))
                    if not 0 <= minutes <= 30:
                        raise ValueError
                except (TypeError, ValueError):
                    return {"ok": False, "message": "A tool change takes 0 to 30 minutes", "tools": self.tools_dict()}
                try:
                    self._set_tools_out(self.tools_out(), change=minutes)
                except OSError as e:
                    return {"ok": False, "message": f"Not kept: {e}", "tools": self.tools_dict()}
                return {"ok": True, "message": "", "tools": self.tools_dict()}
            if act == "have":              # which of them are in this shop
                try:
                    some = {int(t) for t in req.get("tools") or []}
                    self._set_tools_out(self.tools_out() - some if req.get("have") else self.tools_out() | some)
                except (OSError, ValueError, TypeError) as e:
                    return {"ok": False, "message": f"Not kept: {e}", "tools": self.tools_dict()}
                return {"ok": True, "message": "", "tools": self.tools_dict()}
            was = self._what_tools_are() if act in ("bring", "update", "delete") else {}
            if act == "bring":             # a shop's own list: {tools: [{tool, diameter, comment}], only: nothing else is in the shop}
                ok, msg = self._bring_tools(req.get("tools"), req.get("only") is True)
                if not ok:
                    return {"ok": False, "message": msg, "tools": self.tools_dict()}
                out_tool = 0
            elif act in ("update", "add"):
                ok_v, err, vals = tool_table_io.validate_tool_fields(req)
                if not ok_v:
                    return {"ok": False, "message": err, "tools": self.tools_dict()}
                if act == "update":
                    raw_orig = req.get("orig_tool", vals["tool"])
                    ok_o, orig_tool, err_o = tool_table_io._parse_whole(raw_orig, "Original tool (T)", 1, 999)
                    if not ok_o:
                        return {"ok": False, "message": err_o, "tools": self.tools_dict()}
                    ok, msg = tool_table_io.update_tool(tbl, orig_tool=orig_tool, **vals)
                else:
                    if req.get("pocket") in (None, ""):
                        self._pockets([vals], [{}], {int(e.tool): e for e in self.backend.read_tool_table()})
                    ok, msg = tool_table_io.add_tool(tbl, **vals)
                    if ok and vals["tool"] in self.tools_out():          # (its number was that of one this shop hasn't got)
                        try:
                            self._set_tools_out(self.tools_out() - {vals["tool"]})
                        except OSError as e:
                            msg += f", but it could not be ticked: {e}"
                if not ok:
                    return {"ok": False, "message": msg, "tools": self.tools_dict()}
                out_tool = vals["tool"]
            elif act == "delete":
                ok_t, tnum, err_t = tool_table_io._parse_whole(req.get("tool"), "Tool number (T)", 1, 999)
                if not ok_t:
                    return {"ok": False, "message": err_t, "tools": self.tools_dict()}
                ok, msg = tool_table_io.delete_tool(tbl, tool=tnum)
                if not ok:
                    return {"ok": False, "message": msg, "tools": self.tools_dict()}
                out_tool = tnum
            elif act == "load":
                ok_t, tnum, err_t = tool_table_io._parse_whole(req.get("tool"), "Tool number (T)", 1, 999)
                if not ok_t:
                    return {"ok": False, "message": err_t, "tools": self.tools_dict()}
                known = {int(e.tool) for e in self.backend.read_tool_table()}
                if tnum not in known:
                    return {"ok": False, "message": f"Tool T{tnum} is not in the tool table", "tools": self.tools_dict()}
                st = self.backend.poll()
                if st.estop:
                    return {"ok": False, "message": "E-STOP is active — release E-STOP and click POWER", "tools": self.tools_dict()}
                sim_reason = self._simulate_block(st)
                if sim_reason:
                    return {"ok": False, "message": sim_reason, "tools": self.tools_dict()}
                if not st.machine_on:
                    return {"ok": False, "message": "Machine power is OFF — click POWER", "tools": self.tools_dict()}
                if not st.all_homed:
                    missing = ", ".join(unhomed_axes(st)) or "X, Y, Z"
                    return {"ok": False, "message": f"Axes not homed ({missing}) — click HOME first", "tools": self.tools_dict()}
                if not self._machine_idle(st):
                    why = "paused" if st.paused else ("in tool change" if st.tool_change else st.interp_state.lower())
                    return {"ok": False, "message": f"Cannot load T{tnum} while machine is {why} — RESET first", "tools": self.tools_dict()}
                if self._pending_tool_reload:
                    self._pending_tool_reload = False
                    self.backend.reload_tool_table()
                    self._tools_rev += 1
                down = self.before.dives(st, [{"line": 0, "tool": tnum}]) if self._is_real(st) else ""
                if down:
                    return {"ok": False, "message": down, "tools": self.tools_dict()}
                ok, m_msg = self.backend.run_mdi(f"T{tnum} M6 G43 H{tnum}")
                return {
                    "ok": bool(ok),
                    "message": f"Loaded T{tnum}" if ok else (m_msg or f"Could not load T{tnum}"),
                    "tool": tnum,
                    "tools": self.tools_dict(),
                }
            else:
                return {"ok": False, "message": f"unknown tool action '{act}'", "tools": self.tools_dict()}

            # bring / update / add / delete succeeded: clear caches, refresh preview paths, reload machine if idle
            with self.backend._lock:
                self.backend._tool_tbl_cache = None
            try:
                if act in ("delete", "add"):         # (what was said of the number was said of another tool: its row may have been taken out in another program)
                    self.levels.gone({out_tool})
                    self._forget_lengths({out_tool})
                elif act == "update":
                    self.levels.renamed(orig_tool, out_tool)
                    (d0, kind0), (d1, kind1) = was[orig_tool], self._what_tools_are()[out_tool]
                    if abs(d1 - d0) >= 5e-4 and req.get("measured") is not True or not self._same_kind(kind0, kind1):
                        self.levels.library.others({out_tool})
            except OSError as e:
                msg += f", but the short list could not be written: {e}"
            self._forget_changed(was, req.get("measured") is True)
            gcode = str(self.backend.program_info().get("gcode") or "")
            if gcode:
                try:
                    new_segs = parse_gcode_segments(gcode, tool_diameters=self.backend._tool_diameter_map())
                    with self.backend._lock:
                        self.backend._segments = new_segs
                except Exception:
                    pass
            msg += self._tools_changed()
            return {"ok": True, "message": msg, "tool": out_tool, "tools": self.tools_dict()}

    # ------------------------------------------------------------------ MDI
    @classmethod
    def _normalize_mdi_cmd(cls, raw: str) -> tuple[str, str, str]:
        """Return (raw_normalized_with_dollar, display_normalized, 'dp' | 'gcode')."""
        norm_raw, kind = normalize_mdi_dp_block(raw)
        if not norm_raw:
            return "", "", "gcode"
        if kind == "dp":
            disp_lines = []
            for ln in norm_raw.splitlines():
                s = ln.strip().rstrip("$#").strip()
                if not re.match(r"^(?:N\s*\d+(?:\.\d+)?\s*)?\(\s*T\s*\)", s, re.I):
                    s = s.upper()
                disp_lines.append(s)
            return norm_raw, "\n".join(disp_lines), "dp"
        return norm_raw.upper(), norm_raw.upper(), "gcode"

    def _pos_work_in_units(self, st: MachineState, units: str) -> tuple[float, float, float]:
        prog_mm = (units == "mm")
        ini_mm = bool(getattr(self.backend, "ini_is_metric", False))
        scale_p2m = 1.0 if prog_mm == ini_mm else ((1.0 / 25.4) if prog_mm else 25.4)
        return (
            float(st.pos_work[0]) / scale_p2m,
            float(st.pos_work[1]) / scale_p2m,
            float(st.pos_work[2]) / scale_p2m,
        )

    def _mdi_active_feed(self) -> float:
        be = self.backend
        if hasattr(be, "_mdi_feed"):
            return float(getattr(be, "_mdi_feed") or 0.0)
        if hasattr(be, "stat") and hasattr(be, "_stat_lock"):
            try:
                with be._stat_lock:
                    settings = getattr(be.stat, "settings", None) or ()
                    if len(settings) > 1 and settings[1]:
                        return float(settings[1])
            except Exception:
                pass
        return 0.0

    def _mdi_preview_result(
        self,
        ngc_lines: list[str],
        st: MachineState,
        units: str,
        cur_pos_prog: tuple[float, float, float],
        tool: int,
    ) -> dict | None:
        if not ngc_lines:
            return None
        td_map = {int(t): float(d) for t, d in self._tool_table().items() if float(d) > 0}
        u_cmd = "G21" if units == "mm" else "G20"
        inc_cmd = "G91" if 910 in (getattr(st, "active_gcodes", ()) or ()) else "G90"
        prefix = [u_cmd, f"{inc_cmd} G17 G91.1"]
        if tool > 0:
            prefix.append(f"T{tool} M6")
        x0, y0, z0 = cur_pos_prog
        prefix.append(f"G0 X{x0:.6f} Y{y0:.6f} Z{z0:.6f}")
        prefix_len = len(prefix)
        try:
            segs = parse_gcode_segments("\n".join(prefix + ngc_lines), tool_diameters=td_map)
        except Exception:
            return None
        kept = [s for s in segs if int(s.line) > prefix_len]
        if not kept:
            return None
        return _segments_result(kept, line_offset=-prefix_len, changes=[[0, tool]] if tool > 0 else None,
                                gcode="\n".join(prefix + ngc_lines))

    @staticmethod
    def _active_modal_strings(st: MachineState) -> list[str]:
        out: list[str] = []
        for g in getattr(st, "active_gcodes", ()) or ():
            iv = int(g)
            if iv < 0:
                continue
            tok = f"G{iv // 10}" if iv % 10 == 0 else f"G{iv / 10.0:.1f}"
            if tok not in out:
                out.append(tok)
        return out

    @staticmethod
    def _is_real(st: MachineState) -> bool:
        """True on a real LinuxCNC machine; False on the mock machine (demo, offline build, tests)."""
        return st.backend_name == "linuxcnc"

    def _simulate_block(self, st: MachineState) -> str | None:
        """On a real machine, the reason nothing may move while the banner reads SIMULATE.

        Uses the flag that draws the banner (_sim_flags), not only TM3: the banner also reads
        SIMULATE in TM0 when the core is in GRAPHICS mode or a dry run is active. The mock
        machine is not gated, so the demo and the offline build still jog in SIMULATE."""
        if self._is_real(st) and self._sim_flags(st)[0]:
            return SIMULATE_BLOCK_MSG
        return None

    def _unreferenced(self, st: MachineState) -> bool:
        """A real machine with an axis that is not homed: jog is allowed, slow, with no limits."""
        return self._is_real(st) and not st.all_homed

    def _unref_caps(self) -> tuple[float, float]:
        """(largest jog rate per second, largest step) while not referenced, in machine units."""
        k = 25.4 if bool(getattr(self.backend, "ini_is_metric", False)) else 1.0
        return UNREF_JOG_IPS * k, UNREF_STEP_IN * k

    def home_switches(self) -> list[str]:
        """Which of X, Y and Z travel to a home switch, by the machine's INI"""
        ini = str(self.backend.ini_path or "")
        if self._switches[0] != ini:
            self._switches = (ini, homes_by_switch(ini))
        return self._switches[1]

    def _home_is_down(self, st: MachineState) -> str:
        """Why GO HOME is refused, or "". Its first move is Z to machine 0, to lift the tool: where 0 is the table and not the top
        of the travel, it would drive the tool down at full speed."""
        if not self._is_real(st):
            return ""
        low, high = read_axis_limits(getattr(self.backend, "ini_path", None))["Z"]
        if not low - 1e-6 <= 0 <= high + 1e-6:         # (LinuxCNC refuses that move, and goes on with the next one: across, as low as the tool stands)
            return "GO HOME refused: Z 0 is outside of this machine's travel, and the tool could not go up first. Jog the axes instead"
        if not self.hardware.there() or float(st.pos_mach[2]) < 1e-3:
            return ""
        return "GO HOME refused: on this machine Z 0 is below the tool, and it would drive down. Jog the axes instead"

    def _home_confirm(self, st: MachineState, confirmed: bool, axis: int | None = None) -> dict | None:
        """On a real machine HOME is asked back once: it sets machine zero where the axis stands, or moves it to its switch.
        Returns the question to send to the page, or None when HOME may go ahead."""
        if not self._is_real(st) or confirmed:
            for f in self.finders:
                f.rehomed()
            return None
        moving = [a for a in self.home_switches() if axis is None or "XYZ"[axis] == a]
        if moving:
            still = [a for a in "XYZ" if a not in moving] if axis is None else []
            msg = f"HOME moves {' and '.join(moving) if len(moving) < 3 else 'X, Y and Z'} to {'its' if len(moving) == 1 else 'their'} home switch{'' if len(moving) == 1 else 'es'}."
            if still:
                msg += f" It sets zero for {' and '.join(still)} at the current position."
            return {"ok": False, "need_confirm": True, "message": msg + " Is the way clear?", "yes": "YES: MOVE TO THE SWITCHES"}
        if axis is None:
            msg = ("HOME sets machine zero at the current position. "
                   "Are X, Y and Z each on their reference marks?")
            already = any(st.homed)
        else:
            ax = "XYZ"[axis]
            msg = f"HOME {ax} sets {ax} machine zero at the current position. Is {ax} on its reference mark?"
            already = bool(st.homed[axis])
        if already:
            msg += " Already referenced: work offsets and soft limits will move."
        return {"ok": False, "need_confirm": True, "message": msg}

    def _motion_safety_reason(self, st: MachineState, action_label: str, *, jog: bool = False) -> str | None:
        """Why a motion command is refused now, or None. jog=True (step and continuous jog only):
        a real machine may jog before it is referenced; everything else needs homed axes."""
        if st.estop:
            return "E-STOP is active — release E-STOP and click POWER"
        sim_reason = self._simulate_block(st)
        if sim_reason:
            return sim_reason
        if not st.machine_on:
            return "Machine power is OFF — click POWER"
        if not st.all_homed and not (jog and self._is_real(st)):
            missing = ", ".join(unhomed_axes(st)) or "X, Y, Z"
            if self._is_real(st):
                return f"Axes not homed ({missing}) — jog to the reference marks and press HOME first"
            return f"Axes not homed ({missing}) — click HOME first"
        if not self._machine_idle(st):
            why = "paused" if st.paused else ("in tool change" if st.tool_change else st.interp_state.lower())
            return f"Cannot {action_label} while machine is {why} — RESET first"
        return None if jog else self.air.hinders() or None

    def _hinders(self, st: MachineState, **what) -> str:
        """A probe in the spindle, a setter's plate on the block: why nothing is to be started with it"""
        return next((why for f in self.finders if (why := f.hinders(st, **what))), "")

    def _home_block_reason(self, st: MachineState) -> str | None:
        """Why HOME is refused now (both entry points: the deck key and the JOG page)."""
        now = time.monotonic()
        moves = self._is_real(st) and self._moving(st, now) and (self._jog_hold or now - self._stood[1] < JUST_NOW_S)
        # (LinuxCNC takes the zero of an axis that somebody jogs meanwhile, here or on its own screen, where it just is)
        return action_block_reason("home_all", st) or self._simulate_block(st) or ("The machine is moving: wait until it stands still" if moves else None)

    def mdi_dict(self) -> dict:
        st = self.backend.poll()
        reason = self._motion_safety_reason(st, "run MDI")
        wcs = ("G54", "G55", "G56", "G57", "G58", "G59", "G59.1", "G59.2", "G59.3")[max(0, min(8, st.g5x_index - 1))]
        units = "mm" if str(st.program_units or "").lower().startswith("mm") else "inch"
        tool = int(st.tool_in_spindle or 0)
        return {
            "history": list(self._mdi_log),
            "units": units,
            "wcs": wcs,
            "tool": tool,
            "tool_dia": round(self._tool_dia_in_units(tool, units), 6),
            "feed": _clean_num_ctx(self._mdi_active_feed()) if self._mdi_active_feed() > 0 else 0,
            "modals": self._active_modal_strings(st),
            "spindle_rpm": round(float(st.spindle_rpm)),
            "spindle_dir": str(st.spindle_dir or "STOP"),
            "pos_work": [round(float(v), 4) for v in st.pos_work],
            "can_run": reason is None,
            "block_reason": reason or "",
        }

    def _analyze_mdi_cmd(self, raw: str) -> dict:
        norm_raw, norm_disp, kind = self._normalize_mdi_cmd(raw)
        if not norm_raw:
            return {
                "ok": True, "kind": "gcode", "block_kind": "gcode",
                "normalized": "", "norm_raw": "", "gcode_lines": [],
                "translated_ngc": [], "result": None, "tool_profiles": {},
                "cycle_g": None, "cycle_name": None, "cycle_label": None,
                "geometry_issues": [], "warnings": [], "message": "",
            }
        st = self.backend.poll()
        units = "mm" if str(st.program_units or "").lower().startswith("mm") else "inch"
        cur_pos_prog = self._pos_work_in_units(st, units)
        tool = int(st.tool_in_spindle or 0)
        active_feed = self._mdi_active_feed()
        extra_off = getattr(self.backend, "_loaded_extra_offsets", None)
        ngc_lines, trans_err = translate_mdi_dp_block(
            norm_raw,
            units=units,
            pos_work=cur_pos_prog,
            tool=tool,
            feed=active_feed,
            extra_offsets=extra_off,
        )
        cycle_g = None
        cycle_name = None
        cycle_label = None
        geom_issues: list[str] = []
        if kind == "dp":
            for ln in norm_raw.splitlines():
                blk = _parse_single_dp_line(ln)
                if blk and blk.event_id == "X":
                    cyc = _x_cycle_for_fields(blk.fields)
                    if cyc is not None:
                        cycle_g = cyc.g
                        cycle_name = cyc.name
                        cycle_label = f"X{cyc.g} {cyc.name}"
                        tool_dia = self._tool_dia_in_units(tool, units)
                        geom_issues.extend(
                            ext_cycles.validate_cycle_geometry(cyc.g, blk.fields, tool_dia, units=units)
                        )
                    if tool <= 0:
                        geom_issues.append("no tool selected in spindle — cut fit unknown")
                    f_val = _parse_dp_float(blk.fields.get("F"))
                    if active_feed <= 0 and not (f_val is not None and f_val > 0):
                        geom_issues.append("no active feedrate — F defaulted for MDI")
                    break
        u_cmd = "G21" if units == "mm" else "G20"
        mdi_gcode = "\n".join([u_cmd] + ([f"T{tool} M6"] if tool > 0 else []) + list(ngc_lines or []))
        mdi_profiles = self._infer_profiles_for_gcode(mdi_gcode, only_tool=tool) if tool > 0 else {}
        if trans_err:
            return {
                "ok": False, "kind": kind, "block_kind": kind,
                "normalized": norm_disp, "norm_raw": norm_raw, "gcode_lines": [],
                "translated_ngc": [], "result": None, "tool_profiles": mdi_profiles,
                "cycle_g": cycle_g, "cycle_name": cycle_name, "cycle_label": cycle_label,
                "geometry_issues": geom_issues, "warnings": geom_issues,
                "message": trans_err,
            }
        pv_res = self._mdi_preview_result(ngc_lines, st, units, cur_pos_prog, tool)
        return {
            "ok": True, "kind": kind, "block_kind": kind,
            "normalized": norm_disp, "norm_raw": norm_raw, "gcode_lines": ngc_lines,
            "translated_ngc": ngc_lines, "result": pv_res, "tool_profiles": mdi_profiles,
            "cycle_g": cycle_g, "cycle_name": cycle_name, "cycle_label": cycle_label,
            "geometry_issues": geom_issues, "warnings": geom_issues,
            "message": "",
        }

    def mdi_action(self, req: dict) -> dict:
        act = str(req.get("action", "")).strip().lower()
        with self._lock:
            if act == "clear":
                self._mdi_log.clear()
                return {"ok": True, "message": "MDI history cleared", "mdi": self.mdi_dict()}
            raw = str(req.get("cmd", "") or "").strip()
            if act == "preview":
                pv = self._analyze_mdi_cmd(raw)
                pv.pop("norm_raw", None)
                return pv
            if act == "run":
                pv = self._analyze_mdi_cmd(raw)
                norm = pv["normalized"]
                kind = pv["kind"]
                if not norm:
                    return {"ok": False, "message": "Enter a G-code or ConvoMill command first", "mdi": self.mdi_dict()}
                st = self.backend.poll()
                reason = self._motion_safety_reason(st, "run MDI") or self._hinders(st, typed="\n".join([raw, *map(str, pv.get("translated_ngc") or [])]))
                if reason:
                    return {"ok": False, "message": reason, "mdi": self.mdi_dict()}
                if not pv["ok"]:
                    return {"ok": False, "message": pv["message"] or "MDI error", "mdi": self.mdi_dict()}
                ok, msg = self.backend.run_mdi(pv["norm_raw"] or raw)
                entry = {
                    "ts": time.strftime("%H:%M:%S"),
                    "cmd": raw,
                    "normalized": norm,
                    "kind": kind,
                    "ok": bool(ok),
                    "message": str(msg or ("OK" if ok else "MDI error")),
                }
                self._mdi_log.append(entry)
                if len(self._mdi_log) > 100:
                    self._mdi_log = self._mdi_log[-100:]
                if ok:
                    self.core.append_mdi_log(norm, entry["message"])
                return {
                    "ok": bool(ok),
                    "message": entry["message"],
                    "entry": entry,
                    "kind": kind,
                    "block_kind": kind,
                    "translated_ngc": pv["translated_ngc"],
                    "result": pv["result"],
                    "tool_profiles": pv["tool_profiles"],
                    "cycle_g": pv["cycle_g"],
                    "cycle_name": pv["cycle_name"],
                    "cycle_label": pv["cycle_label"],
                    "geometry_issues": pv["geometry_issues"],
                    "mdi": self.mdi_dict(),
                }
            return {"ok": False, "message": f"unknown MDI action '{act}'", "mdi": self.mdi_dict()}

    # ------------------------------------------------------------------ JOG
    @staticmethod
    def _parse_jog_axis(raw_ax) -> int | None:
        if isinstance(raw_ax, bool):
            return None
        if isinstance(raw_ax, int):
            return raw_ax if raw_ax in (0, 1, 2) else None
        s = str(raw_ax if raw_ax is not None else "").strip().upper()
        if s in ("0", "X"):
            return 0
        if s in ("1", "Y"):
            return 1
        if s in ("2", "Z"):
            return 2
        return None

    def jog_dict(self) -> dict:
        st = self.backend.poll()
        reason = self._motion_safety_reason(st, "jog", jog=True)
        # go_reason: GO HOME and work-offset zeroing still need homed axes
        go_reason = self._motion_safety_reason(st, "go home")
        unref = reason is None and self._unreferenced(st)
        cap_rate, cap_step = self._unref_caps()
        home_reason = self._home_block_reason(st)
        sp_on_reason = None
        if st.estop:
            sp_on_reason = "E-STOP is active — release E-STOP and click POWER"
        elif self._simulate_block(st):
            sp_on_reason = self._simulate_block(st)
        elif not st.machine_on:
            sp_on_reason = "Machine power is OFF — click POWER"
        elif not self._machine_idle(st):
            why = "paused" if st.paused else ("in tool change" if st.tool_change else st.interp_state.lower())
            sp_on_reason = f"Cannot start spindle while machine is {why} — RESET first"
        ini_mm = bool(getattr(self.backend, "ini_is_metric", False))
        prog_units = "mm" if str(st.program_units or "").lower().startswith("mm") else "inch"
        wcs = self._WCS_NAMES[max(0, min(8, st.g5x_index - 1))]
        r4 = lambda v: [round(float(x), 4) for x in v]  # noqa: E731
        steps = [0.001, 0.01, 0.1, 1.0, 10.0] if ini_mm else [0.0001, 0.001, 0.01, 0.1, 1.0]
        rates = [
            {"id": "slow", "label": "SLOW", "vel_ips": 1.5 if ini_mm else 0.05},
            {"id": "med", "label": "MED", "vel_ips": 5.0 if ini_mm else 0.20},
            {"id": "fast", "label": "FAST", "vel_ips": 15.0 if ini_mm else 0.60},
            {"id": "rapid", "label": "RAPID", "vel_ips": 25.0 if ini_mm else 1.00},
        ]
        axis_limits = read_axis_limits(getattr(self.backend, "ini_path", None))
        return {
            "units": prog_units,
            "ini_units": "mm" if ini_mm else "inch",
            "wcs": wcs,
            "pos_work": r4(st.pos_work),
            "pos_mach": r4(st.pos_mach),
            "homed": list(st.homed),
            "all_homed": bool(st.all_homed),
            "overtravel": str(st.overtravel or ""),
            "can_jog": reason is None,
            "block_reason": reason or "",
            # real machine, not homed: jog is allowed but capped, and there are no travel limits
            "unreferenced": unref,
            "unref_note": UNREF_NOTE if unref else "",
            "unref_rate_cap": cap_rate if unref else None,
            "unref_step_cap": cap_step if unref else None,
            "can_go_home": go_reason is None,
            "go_home_reason": go_reason or "",
            "home_confirm": self._is_real(st),
            "can_home": home_reason is None,
            "home_reason": home_reason or "",
            "can_spindle_on": sp_on_reason is None,
            "spindle_reason": sp_on_reason or "",
            "spindle_dir": str(st.spindle_dir or "STOP"),
            "spindle_rpm": round(float(st.spindle_rpm)),
            "spindle_selector": str(st.spindle_selector or "AUTO"),
            "spindle_brake": str(st.spindle_brake or "AUTO"),
            "coolant_selector": str(st.coolant_selector or "AUTO"),
            "coolant_flood": bool(st.coolant_flood),
            "coolant_mist": bool(st.coolant_mist),
            "steps": steps,
            "rates": rates,
            "limits": {ax: [round(float(lo), 4), round(float(hi), 4)] for ax, (lo, hi) in axis_limits.items()},
            "going_home": self._go_home_watch(st),
        }

    def jog_action(self, req: dict) -> dict:
        act = str(req.get("action", "")).strip().lower()
        if act == "cont_stop":
            # the stop goes out first, without waiting for the console lock
            raw_ax = req.get("axis")
            if raw_ax is not None and str(raw_ax).strip() != "":
                ax_idx = self._parse_jog_axis(raw_ax)
                if ax_idx is not None:
                    self._stop_now("jog", [ax_idx])
            elif self._going_home is not None:
                self._stop_now("abort")
            else:
                self._stop_now("jog")
        if act == "cont_hold":
            # heartbeat while a jog button is held (~10 Hz): only the hold table, never the
            # console lock, so a busy console cannot make the watchdog stop a held jog
            ax_idx = self._parse_jog_axis(req.get("axis"))
            if ax_idx is None:
                return {"ok": False, "message": "Invalid axis (use 0, 1, or 2)"}
            with self._jog_lock:
                if ax_idx not in self._jog_hold:
                    return {"ok": False, "held": False,
                            "message": f"Jog {'XYZ'[ax_idx]} is not running (stopped by the service)"}
                self._jog_hold[ax_idx] = time.monotonic() + JOG_HOLD_S
            return {"ok": True, "held": True}
        with self._lock:
            st = self.backend.poll()
            ini_mm = bool(getattr(self.backend, "ini_is_metric", False))
            default_rate = 12.7 if ini_mm else 0.5
            if act == "cont_stop":
                raw_ax = req.get("axis")
                if raw_ax is not None and str(raw_ax).strip() != "":
                    ax_idx = self._parse_jog_axis(raw_ax)
                    if ax_idx is None:
                        return {"ok": False, "message": f"Invalid axis '{raw_ax}'", "jog": self.jog_dict()}
                    axes = [ax_idx]
                else:
                    axes = [0, 1, 2]
                    if self._going_home is not None:
                        # STOP JOG / Esc also stops a GO HOME: abort the queued MDI moves (as RESET does)
                        self._going_home = None
                        self.backend.rewind()
                        with self.core._lock:
                            self.core._log("GO HOME stopped")
                            self.core._bump()
                        self.core.notify_change()
                        return {"ok": True, "message": "GO HOME stopped", "jog": self.jog_dict()}
                for a in axes:
                    with self._jog_lock:
                        self._jog_hold.pop(a, None)
                    self.backend.jog_stop(a)
                return {"ok": True, "message": "Jog stopped", "jog": self.jog_dict()}

            if act in ("step", "cont_start"):
                ax_idx = self._parse_jog_axis(req.get("axis"))
                if ax_idx is None:
                    return {"ok": False, "message": "Invalid axis (use 0, 1, or 2)", "jog": self.jog_dict()}
                raw_dir = req.get("dir")
                if raw_dir in ("+", 1, "1"):
                    d = 1
                elif raw_dir in ("-", -1, "-1"):
                    d = -1
                else:
                    return {"ok": False, "message": "Invalid jog direction (use 1 or -1)", "jog": self.jog_dict()}
                rate = default_rate
                if req.get("rate") is not None and str(req.get("rate")).strip() != "":
                    r_val = _parse_dp_float(req.get("rate"))
                    if r_val is None or r_val <= 0:
                        return {"ok": False, "message": "Jog rate must be > 0", "jog": self.jog_dict()}
                    rate = r_val
                reason = self._motion_safety_reason(st, "jog", jog=True)
                if reason:
                    return {"ok": False, "message": reason, "jog": self.jog_dict()}
                unref = self._unreferenced(st)
                cap_rate, cap_step = self._unref_caps()
                if unref:
                    rate = min(rate, cap_rate)
                ov_reason = action_block_reason("jog", st, extra=f"{'XYZ'[ax_idx]}{'+' if d > 0 else '-'}")
                if ov_reason:
                    return {"ok": False, "message": ov_reason, "jog": self.jog_dict()}
                if act == "step":
                    inc = _parse_dp_float(req.get("inc"))
                    if inc is None or inc <= 0:
                        return {"ok": False, "message": "Step increment must be > 0", "jog": self.jog_dict()}
                    capped = unref and inc > cap_step
                    if capped:
                        inc = cap_step
                    ok = bool(self.backend.jog_increment(ax_idx, d * inc, rate))
                    msg = f"Jogged {'XYZ'[ax_idx]} {'+' if d > 0 else '-'}{inc:g}" if ok else "Step jog failed"
                    if ok and capped:
                        msg += f" (NOT REFERENCED: step capped at {cap_step:g})"
                else:
                    ok = bool(self.backend.jog_continuous(ax_idx, d, rate))
                    msg = f"Jogging {'XYZ'[ax_idx]} {'+' if d > 0 else '-'}" if ok else "Continuous jog failed"
                    if ok:
                        with self._jog_lock:
                            self._jog_hold[ax_idx] = time.monotonic() + JOG_HOLD_S
                    # "hold_ms": how often the page must send cont_hold to keep it moving
                    return {"ok": ok, "message": msg, "hold_ms": int(JOG_HOLD_S * 1000),
                            "jog": self.jog_dict()}
                return {"ok": ok, "message": msg, "jog": self.jog_dict()}

            if act == "zero_axis":
                raw_ax = req.get("axis")
                ax_s = str(raw_ax if raw_ax is not None else "").strip().upper()
                if ax_s in ("0", "1", "2"):
                    ax_s = ("X", "Y", "Z")[int(ax_s)]
                if ax_s not in ("X", "Y", "Z", "XY", "ALL", "XYZ"):
                    return {"ok": False, "message": f"Invalid axis '{raw_ax}'", "jog": self.jog_dict()}
                reason = self._motion_safety_reason(st, f"zero {ax_s}")
                if reason:
                    return {"ok": False, "message": reason, "jog": self.jog_dict()}
                if ax_s in ("ALL", "XYZ"):
                    ok = all(self.backend.zero_axis(i)[0] for i in (0, 1, 2))
                    msg = "Zeroed X, Y & Z work offset" if ok else "Zero XYZ failed"
                elif ax_s == "XY":
                    ok0, _ = self.backend.zero_axis(0)
                    ok1, msg1 = self.backend.zero_axis(1)
                    ok = bool(ok0 and ok1)
                    msg = "Zeroed X & Y work offset" if ok else str(msg1 or "Zero XY failed")
                else:
                    ok, msg = self.backend.zero_axis({"X": 0, "Y": 1, "Z": 2}[ax_s])
                if ok:
                    with self.core._lock:
                        self.core._log(str(msg))
                        self.core._bump()
                    self.core.notify_change()
                return {"ok": bool(ok), "message": str(msg or ""), "jog": self.jog_dict()}

            if act == "spindle":
                sel = str(req.get("dir", "")).strip().upper() if req.get("dir") is not None else None
                brk = str(req.get("brake", "")).strip().upper() if req.get("brake") is not None else None
                if sel is not None and sel not in ("CW", "CCW", "OFF", "AUTO"):
                    return {"ok": False, "message": f"Invalid spindle dir '{sel}'", "jog": self.jog_dict()}
                if brk is not None and brk not in ("AUTO", "OFF"):
                    return {"ok": False, "message": f"Invalid spindle brake '{brk}'", "jog": self.jog_dict()}
                if sel is None and brk is None:
                    return {"ok": False, "message": "Specify spindle dir or brake", "jog": self.jog_dict()}
                if sel in ("CW", "CCW"):
                    if st.estop:
                        return {"ok": False, "message": "E-STOP is active — release E-STOP and click POWER", "jog": self.jog_dict()}
                    sim_reason = self._simulate_block(st)
                    if sim_reason:
                        return {"ok": False, "message": sim_reason, "jog": self.jog_dict()}
                    if not st.machine_on:
                        return {"ok": False, "message": "Machine power is OFF — click POWER", "jog": self.jog_dict()}
                    if self._hinders(st, spindle=True):
                        return {"ok": False, "message": self._hinders(st, spindle=True), "jog": self.jog_dict()}
                    if not self._machine_idle(st):
                        why = "paused" if st.paused else ("in tool change" if st.tool_change else st.interp_state.lower())
                        return {"ok": False, "message": f"Cannot start spindle while machine is {why} — RESET first", "jog": self.jog_dict()}
                if sel == "OFF" and (st.estop or not st.machine_on):
                    return {"ok": True, "message": "Spindle OFF", "jog": self.jog_dict()}
                ok = bool(self.backend.set_spindle(selector=sel, brake=brk))
                msg = f"Spindle {sel or brk}" if ok else "Spindle command failed"
                return {"ok": ok, "message": msg, "jog": self.jog_dict()}

            if act == "coolant":
                mode = str(req.get("mode", "")).strip().upper()
                if mode not in ("OFF", "MAN", "AUTO"):
                    return {"ok": False, "message": f"Invalid coolant mode '{mode}'", "jog": self.jog_dict()}
                if mode == "MAN":
                    reason = action_block_reason("coolant", st) or self._simulate_block(st)
                    if reason:
                        return {"ok": False, "message": reason, "jog": self.jog_dict()}
                elif mode == "OFF" and (st.estop or not st.machine_on):
                    return {"ok": True, "message": "Coolant OFF", "jog": self.jog_dict()}
                ok = bool(self.backend.set_coolant(mode))
                msg = f"Coolant {mode}" if ok else "Coolant command failed"
                return {"ok": ok, "message": msg, "jog": self.jog_dict()}

            if act == "go_home":
                # Rapid back to machine home (G53 X0 Y0 Z0): Z up first so the tool clears the part,
                # then X and Y together. Not HOME, which only sets the reference (in place here).
                reason = self._motion_safety_reason(st, "go home")
                if reason:
                    return {"ok": False, "message": reason, "jog": self.jog_dict()}
                if all(abs(float(v)) < 1e-4 for v in st.pos_mach[:3]):
                    return {"ok": True, "message": "Already at machine home", "jog": self.jog_dict()}
                down = self._home_is_down(st)
                if down:
                    return {"ok": False, "message": down, "jog": self.jog_dict()}
                for ln in GO_HOME_MDI:
                    ok, msg = self.backend.run_mdi(ln)
                    if not ok:
                        if ln != GO_HOME_MDI[0]:
                            self.backend.rewind()   # never leave Z up with XY refused half way
                        return {"ok": False, "message": f"GO HOME failed: {msg}", "jog": self.jog_dict()}
                self._going_home = time.monotonic()
                with self.core._lock:
                    self.core._log("GO HOME: " + "; ".join(GO_HOME_MDI))
                    self.core._bump()
                self.core.notify_change()
                return {"ok": True, "message": "Going home: Z up first, then X and Y", "jog": self.jog_dict()}

            if act == "home":
                reason = self._home_block_reason(st)
                if reason:
                    return {"ok": False, "message": reason, "jog": self.jog_dict()}
                raw_ax = req.get("axis")
                one_axis = raw_ax is not None and str(raw_ax).strip() != ""
                ax_idx = self._parse_jog_axis(raw_ax) if one_axis else None
                if one_axis and ax_idx is None:
                    return {"ok": False, "message": f"Invalid axis '{raw_ax}'", "jog": self.jog_dict()}
                ask = self._home_confirm(st, req.get("confirm") is True, ax_idx)
                if ask:
                    return {**ask, "jog": self.jog_dict()}
                if one_axis:
                    ok = bool(self.backend.home_axis(ax_idx))
                    msg = f"Homing {'XYZ'[ax_idx]}" if ok else "Home axis failed"
                else:
                    ok = bool(self.backend.home_all())
                    msg = "Homing" if ok else "Home all failed"
                return {"ok": ok, "message": msg, "jog": self.jog_dict()}

            return {"ok": False, "message": f"unknown jog action '{act}'", "jog": self.jog_dict()}

    # ------------------------------------------------------------------ SET UP
    _WCS_NAMES = ("G54", "G55", "G56", "G57", "G58", "G59", "G59.1", "G59.2", "G59.3")
    # The names are the real executive's SET UP screen (001.I03.12, read in the emulator). Only TM0 and
    # TM3 do on LinuxCNC what the name says; the others are refused so that nobody runs a part in
    # "Z AXIS INHIBIT" while Z still moves.
    _TEST_MODES = (
        ("TM0", "NORMAL", "Normal execution", True),
        ("TM1", "RAPID OVERRIDE", "Not on LinuxCNC yet: use the RAPID buttons", False),
        ("TM2", "Z AXIS INHIBIT", "Not on LinuxCNC yet: Z would still move", False),
        ("TM3", "ALL INHIBIT", "SIMULATE: CYCLE START draws the program, nothing moves", True),
        ("TM4", "LAG DISPLAY", "Not on LinuxCNC yet (following error lives in the servo drives)", False),
        ("TM5", "AXIS TRACKING", "Not on LinuxCNC yet (drives off, position follows the encoders)", False),
    )
    _TM_AVAILABLE = {c for c, _l, _d, ok in _TEST_MODES if ok}

    def _read_wcs_table(self, st: MachineState) -> list[dict]:
        rows: list[tuple[float, float, float]] = [(0.0, 0.0, 0.0)] * 9
        g5x_map = getattr(self.backend, "_g5x_offsets", None)
        if isinstance(g5x_map, dict):
            for i in range(1, 10):
                off = g5x_map.get(i) or (0.0, 0.0, 0.0)
                rows[i - 1] = (float(off[0]), float(off[1]), float(off[2]))
        else:
            pfile = self.backend._read_ini_path_option("RS274NGC", "PARAMETER_FILE") if hasattr(self.backend, "_read_ini_path_option") else None
            if pfile and pfile.is_file():
                try:
                    params: dict[int, float] = {}
                    for ln in pfile.read_text(encoding="utf-8", errors="replace").splitlines():
                        parts = ln.split()
                        if len(parts) >= 2 and parts[0].isdigit():
                            params[int(parts[0])] = float(parts[1])
                    for i in range(1, 10):
                        base = 5221 + 20 * (i - 1)
                        rows[i - 1] = (params.get(base, 0.0), params.get(base + 1, 0.0), params.get(base + 2, 0.0))
                except Exception:
                    pass
        cur_idx = max(1, min(9, int(st.g5x_index or 1)))
        rows[cur_idx - 1] = tuple(float(v) for v in st.g5x_offset[:3])
        return [
            {
                "index": i,
                "e_code": f"E{i}",
                "name": self._WCS_NAMES[i - 1],
                "x": round(rows[i - 1][0], 4),
                "y": round(rows[i - 1][1], 4),
                "z": round(rows[i - 1][2], 4),
                "active": (i == cur_idx),
            }
            for i in range(1, 10)
        ]

    def setup_dict(self) -> dict:
        st = self.backend.poll()
        reason = self._motion_safety_reason(st, "change machine setup")
        cur_idx = max(1, min(9, int(st.g5x_index or 1)))
        return {
            "test_mode": str(self.core.setup_tm or "TM0"),
            "test_modes": [{"code": c, "label": lbl, "desc": d, "available": ok} for c, lbl, d, ok in self._TEST_MODES],
            "prog_inhibit": str(self.core.setup_pi or "PI0"),
            "units": "mm" if str(st.program_units or "").lower().startswith("mm") else "inch",
            "ini_units": "mm" if getattr(self.backend, "ini_is_metric", False) else "inch",
            "optional_stop": bool(st.optional_stop),
            "block_delete": bool(st.block_delete),
            "wcs_active": cur_idx,
            "wcs_name": self._WCS_NAMES[cur_idx - 1],
            "wcs_table": self._read_wcs_table(st),
            "pos_work": [round(float(v), 4) for v in st.pos_work],
            "pos_mach": [round(float(v), 4) for v in st.pos_mach],
            "tool_offset": [round(float(v), 4) for v in st.tool_offset],
            "zeros": self._zeros_for_part(),
            "can_move": reason is None,
            "block_reason": reason or "",
        }

    def _apply_setup_code(self, raw_code: str) -> tuple[bool, str]:
        code = str(raw_code or "").strip().upper()
        if not code:
            return False, "Enter a SET UP code (TM0–TM5, PI0/PI1, SM0/SM1, E1–E9)"
        if code in ("TM0", "TM1", "TM2", "TM3", "TM4", "TM5"):
            if code not in self._TM_AVAILABLE:
                label = next(lbl for c, lbl, _d, _ok in self._TEST_MODES if c == code)
                return False, f"{code} {label} is not available on LinuxCNC yet"
            st = self.backend.poll()
            if (code == "TM3" or self.core.setup_tm == "TM3") and not self._machine_idle(st):
                return False, f"Cannot switch SIMULATE/TM3 while machine is {st.interp_state.lower()} — RESET first"
            if code != "TM3":
                self._live_test_mode = code
            self.core.set_test_mode(code)
            return True, f"Test mode {code}"
        if code in ("PI0", "PI1"):
            with self.core._lock:
                self.core.setup_pi = code
                self.core._log(f"PROGRAM INPUT {code}")
                self.core._bump()
            self.core.notify_change()
            return True, f"Program input {code}"
        if code in ("SM0", "SM1"):
            return self._set_setup_units("inch" if code == "SM0" else "mm")
        if re.fullmatch(r"E?[1-9]", code):
            idx = int(code[-1])
            st = self.backend.poll()
            reason = self._motion_safety_reason(st, f"select {self._WCS_NAMES[idx - 1]}")
            if reason:
                return False, reason
            ok, msg = self.backend.select_wcs(idx)
            if ok:
                with self.core._lock:
                    self.core._log(msg)
                    self.core._bump()
                self.core.notify_change()
            return bool(ok), str(msg or f"Selected {self._WCS_NAMES[idx - 1]}")
        return False, f"Unknown setup code '{code}' (use TM0–TM5, PI0/PI1, SM0/SM1, E1–E9)"

    def _set_setup_units(self, target: str) -> tuple[bool, str]:
        u = "mm" if str(target or "").strip().lower() in ("mm", "g21", "sm1", "metric") else "inch"
        st = self.backend.poll()
        reason = self._motion_safety_reason(st, "change units")
        if reason:
            return False, reason
        ok, msg = self.backend.run_mdi("G21" if u == "mm" else "G20")
        if ok:
            with self.core._lock:
                empty = not self.core.prog_blocks
            if empty:                                     # a program keeps the units it was written in
                self.core.set_loaded_units(u)
            with self.core._lock:
                self.core._log(f"UNITS: {'MM (G21)' if u == 'mm' else 'INCH (G20)'}")
                self.core._bump()
            self.core.notify_change()
        return bool(ok), ("Units set to MM (G21)" if u == "mm" else "Units set to INCH (G20)") if ok else str(msg or "Units change failed")

    def setup_action(self, req: dict) -> dict:
        act = str(req.get("action", "")).strip().lower()
        with self._lock:
            st = self.backend.poll()
            if act == "air":
                return self.air.action(st, req)
            if act == "code":
                ok, msg = self._apply_setup_code(str(req.get("code", "")))
            elif act == "test_mode":
                ok, msg = self._apply_setup_code(str(req.get("mode", "")))
            elif act == "prog_inhibit":
                val = req.get("inhibit")
                if isinstance(val, str):
                    code = "PI1" if val.strip().upper() in ("PI1", "1", "TRUE", "ON") else "PI0"
                else:
                    code = "PI1" if bool(val) else "PI0"
                ok, msg = self._apply_setup_code(code)
            elif act == "units":
                ok, msg = self._set_setup_units(str(req.get("units", "")))
            elif act == "optional_stop":
                want = bool(req.get("on"))
                ok = bool(self.backend.set_optional_stop(want))
                msg = f"M01 Optional Stop {'ON' if want else 'OFF'}" if ok else "Could not change M01 Optional Stop"
            elif act == "block_delete":
                want = bool(req.get("on"))
                ok = bool(self.backend.set_block_delete(want))
                msg = f"Block Delete {'ON' if want else 'OFF'}" if ok else "Could not change Block Delete"
            elif act == "select_wcs":
                ok_i, idx, err_i = tool_table_io._parse_whole(req.get("index"), "WCS index", 1, 9)
                if not ok_i:
                    return {"ok": False, "message": err_i, "setup": self.setup_dict()}
                ok, msg = self._apply_setup_code(f"E{idx}")
            elif act == "zero_axis":
                ax = str(req.get("axis", "")).strip().upper()
                if ax not in ("X", "Y", "Z", "XY"):
                    return {"ok": False, "message": f"Invalid axis '{ax}'", "setup": self.setup_dict()}
                reason = self._motion_safety_reason(st, f"zero {ax}")
                if reason:
                    return {"ok": False, "message": reason, "setup": self.setup_dict()}
                idx = int(st.g5x_index or 1)
                if "index" in req and req.get("index") is not None:
                    ok_i, idx, err_i = tool_table_io._parse_whole(req.get("index"), "WCS index", 1, 9)
                    if not ok_i:
                        return {"ok": False, "message": err_i, "setup": self.setup_dict()}
                try:
                    high = float(req.get("at") or 0) if ax == "Z" else 0.0          # (it touches so much over the zero, in inches)
                except (TypeError, ValueError):
                    high = math.nan
                if not (math.isfinite(high) and abs(high) < 40):
                    return {"ok": False, "message": "At what height does it touch?", "setup": self.setup_dict()}
                if high:
                    ok, msg = self._z_is(high, idx)
                    msg = f"Z of {self._WCS_NAMES[idx - 1]} is set" if ok else msg
                elif idx != int(st.g5x_index or 1):
                    # Zero the selected row without making it the active one (G10 L20 Pn).
                    words = " ".join(f"{a}0" for a in ax)
                    ok, msg = self.backend.run_mdi(f"G10 L20 P{idx} {words}")
                    if ok:
                        msg = f"Zeroed {ax} of {self._WCS_NAMES[idx - 1]} (still active: {self._WCS_NAMES[int(st.g5x_index or 1) - 1]})"
                elif ax == "XY":
                    ok0, _ = self.backend.zero_axis(0)
                    ok1, msg1 = self.backend.zero_axis(1)
                    ok = bool(ok0 and ok1)
                    msg = "Zeroed X & Y work offset" if ok else str(msg1 or "Zero XY failed")
                else:
                    ok, msg = self.backend.zero_axis({"X": 0, "Y": 1, "Z": 2}[ax])
                if ok:
                    with self.core._lock:
                        self.core._log(str(msg))
                        self.core._bump()
                    self.core.notify_change()
            elif act == "set_offset":
                ok_i, idx, err_i = tool_table_io._parse_whole(req.get("index"), "WCS index", 1, 9)
                if not ok_i:
                    return {"ok": False, "message": err_i, "setup": self.setup_dict()}
                mode = str(req.get("mode", "touch_off")).strip().lower()
                if mode not in ("touch_off", "origin"):
                    return {"ok": False, "message": "Offset mode must be touch_off or origin", "setup": self.setup_dict()}
                reason = self._motion_safety_reason(st, f"set {self._WCS_NAMES[idx - 1]} offset")
                if reason:
                    return {"ok": False, "message": reason, "setup": self.setup_dict()}
                words: list[str] = []
                for ax in ("x", "y", "z"):
                    raw_v = req.get(ax)
                    if raw_v is not None and str(raw_v).strip() != "":
                        ok_f, fval, err_f = tool_table_io._parse_float(raw_v, ax.upper(), nonneg=False)
                        if not ok_f:
                            return {"ok": False, "message": err_f, "setup": self.setup_dict()}
                        words.append(f"{ax.upper()}{tool_table_io._fmt_num(fval)}")
                if not words:
                    return {"ok": False, "message": "Enter at least one X, Y, or Z value", "setup": self.setup_dict()}
                l_code = "L20" if mode == "touch_off" else "L2"
                cmd = f"G10 {l_code} P{idx} " + " ".join(words)
                ok, msg = self.backend.run_mdi(cmd)
                if ok:
                    msg = f"Updated {self._WCS_NAMES[idx - 1]} ({'touch-off' if mode == 'touch_off' else 'origin'}: {' '.join(words)})"
                    with self.core._lock:
                        self.core._log(msg)
                        self.core._bump()
                    self.core.notify_change()
            elif act in ("tool_zero", "tool_measure", "tool_trust", "tool_holders", "tool_stop", "tool_from", "tool_forget"):
                ok, msg = self._tool_length_action(st, act, req)
            elif act in ("turn_stop", "turn_from", "turn_zero"):
                ok, msg = self.turns.action(st, act, req)
            elif act in ("probe", "setter", "inspect"):
                ok, msg = {"probe": self.probe, "setter": self.setter, "inspect": self.inspect}[act].action(st, req)
            elif act == "touch_edge":
                ok, msg = self._touch_edge(st, str(req.get("axis", "")).upper(), req.get("at"), req.get("index"))
            elif act in ("keep_zero", "use_zero"):
                ok, msg = self._keep_zero(st, str(req.get("which", ""))) if act == "keep_zero" else self._use_zero(st, str(req.get("which", "")))
            else:
                ok, msg = False, f"unknown setup action '{act}'"
            return {"ok": bool(ok), "message": str(msg or ""), "setup": self.setup_dict()}

    # The X and Y of a zero are worth keeping, as places on the machine: "default" (a vise stop, say) and
    # "part", the zero each program was last cut with. Z is always set by hand: it moves with the stock.
    # They are as good as the machine's home, which on a mill without switches is set by eye.
    def _zeros(self) -> dict:
        if not self._is_real(self.backend.poll()):
            return self._demo_zeros
        try:
            raw = json.loads(ZEROS_FILE.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            raw = {}
        return raw if isinstance(raw, dict) else {}

    def _zeros_for_part(self) -> dict:
        z = self._zeros()
        name = Path(self._file_title(self.backend.program_info())).stem.lower()
        ok = lambda v: v if isinstance(v, dict) and all(isinstance(v.get(a), (int, float)) and math.isfinite(v[a]) for a in "xy") else None  # noqa: E731
        parts = z.get("parts") if isinstance(z.get("parts"), dict) else {}
        return {"default": ok(z.get("default")), "part": ok(parts.get(name)) if name else None}

    def _keep_zero(self, st: MachineState, which: str) -> tuple[bool, str]:
        if which not in ("default", "part"):
            return False, "Keep it as the default zero, or as the part's"
        if not st.all_homed:
            return False, "Home the machine first: a zero is kept as a place on the machine"
        mm = bool(getattr(self.backend, "ini_is_metric", False))
        row = {"x": round(float(st.g5x_offset[0]), 5), "y": round(float(st.g5x_offset[1]), 5), "units": "mm" if mm else "inch"}
        z = dict(self._zeros())
        if which == "default":
            z["default"] = row
        else:
            name = Path(self._file_title(self.backend.program_info())).stem.lower()
            if not name:
                return False, "No program loaded"
            parts = dict(z.get("parts") or {})
            parts.pop(name, None)
            parts[name] = row
            z["parts"] = dict(list(parts.items())[-200:])
        if self._is_real(st):
            ZEROS_FILE.parent.mkdir(parents=True, exist_ok=True)
            tmp = ZEROS_FILE.with_name(ZEROS_FILE.name + ".tmp")
            tmp.write_text(json.dumps(z, indent=1), encoding="utf-8")
            os.replace(tmp, ZEROS_FILE)
        else:
            self._demo_zeros = z
        return True, "Kept as the default zero" if which == "default" else "Kept as this part's zero"

    # Tool lengths: tool_lengths.py says which are known; here they are set. Every length counts from the
    # tool that Z zero was set with, so both are set with LinuxCNC told which tool is in.
    def _tool_lengths(self, st: MachineState) -> ToolLengths:
        if self._lens is None:
            raw = None
            if self._is_real(st):
                try:
                    raw = json.loads(LENGTHS_FILE.read_text(encoding="utf-8"))
                except (OSError, ValueError):
                    pass
            self._lens = ToolLengths(raw)
        return self._lens

    def _save_lengths(self, st: MachineState) -> None:
        if not self._is_real(st):
            return
        try:
            LENGTHS_FILE.parent.mkdir(parents=True, exist_ok=True)
            tmp = LENGTHS_FILE.with_name(LENGTHS_FILE.name + ".tmp")
            tmp.write_text(json.dumps(self._lens.data(), indent=1), encoding="utf-8")
            os.replace(tmp, LENGTHS_FILE)
        except OSError:
            pass                            # not kept over a restart: then they are asked for again

    def _table_z(self) -> dict[int, float]:
        return {int(e.tool): float(e.z_offset) for e in self.backend.read_tool_table()}

    @staticmethod
    def _z_zero(st: MachineState) -> tuple[int, float]:
        return int(st.g5x_index or 1), float(st.g5x_offset[2])

    def _program_stops(self, info: dict) -> list[dict]:
        """The program's tool changes: tool_lengths.stops(), each with at (where the whole program stands
        then, inches), lift (above everything it does) and why it can't be started there ("": it can)."""
        if self._stops[0] != info.get("version"):
            gcode = str(info.get("gcode") or "")
            segs = info.get("segments") or []
            found = program_stops(gcode)
            high = max((float(s.z1) for s in segs), default=0.0)
            for s in found:
                k = bisect_left(segs, s["line"], key=lambda q: int(q.line))          # (its moves are in the order of its lines)
                s["at"] = (float(segs[k - 1].x1), float(segs[k - 1].y1), float(segs[k - 1].z1)) if k else None
                s["lift"] = high + 1.0
                s["why"] = rest_of(gcode, s["line"], s["at"], s["lift"], only_why=True)[1]
            self._stops = (info.get("version"), found)
        return self._stops[1]

    @staticmethod
    def _stop_of(stops: list[dict], tool: int, line: int = 0) -> dict:
        """The change this tool comes in at (after this line, if there is one), else a plain one."""
        mine = [s for s in stops if s["tool"] == tool]
        return next((s for s in mine if s["line"] >= line), mine[-1] if mine else {"line": 0, "tool": tool, "h": tool, "wcs": 0, "why": "none"})

    def _change_now(self, st: MachineState, stops: list[dict]) -> dict | None:
        """The change of the program that the machine waits at: a tool can come in more than once."""
        return next((s for s in stops if s["tool"] == int(st.tool_change_number or 0) and s["line"] >= self._live.behind(self.backend.run_from)), None)

    def _waiting_stop(self, st: MachineState, stops: list[dict]) -> int:
        """The line of the change the machine waits at, when its tool can be measured there; else 0."""
        if not st.tool_change or int(st.tool_change_number or 0) <= 0:
            return 0
        s = self._change_now(st, stops)
        return s["line"] if s and s["h"] and not s["why"] else 0

    def _lengths_state(self, st: MachineState, info: dict) -> dict:
        k = self._tool_lengths(st)
        changed = k.unhomed() if not st.all_homed else False
        if k.spindle(int(st.tool_in_spindle or 0)) or changed:
            self._save_lengths(st)
        stops = self._program_stops(info)
        z, zero = {0: 0.0, **self._table_z()}, self._z_zero(st)
        ver = info.get("version")
        if st.task_mode == "AUTO" and not self._machine_idle(st) and not self.air.running():
            self._ran = (time.monotonic(), max(self._live.line, self.backend.run_from), ver)
        if self._from and self._from["version"] != ver and self._machine_idle(st):
            # the program was edited since the place was kept: it is the same place when all before it is
            same = self._same_until(self._from_src[1], self._from["line"], info, self._from["tool"]) if self._from_src[0] == self._from["version"] and ver == self._edit_ver else 0
            self._from = {"tool": self._from["tool"], "line": same, "version": ver} if same else None
        if self._from and self._from["version"] == ver and self._from_src[0] != ver:
            self._from_src = (ver, str(info.get("gcode") or ""))
        at = lambda w: {"tool": w["tool"], "line": w["line"]} if w and w["version"] == ver else None  # noqa: E731
        at_zero = lambda w: zero if w in (0, zero[0]) else (w, k.zero[1]) if k.zero and k.zero[0] == w else (w, k.zeros.get(w, math.inf))  # noqa: E731
        known = [s["tool"] for s in stops if (s["wcs"] in (0, zero[0]) or self.turns.found(info)) and k.known(s["tool"], z.get(s["h"]), at_zero(s["wcs"]))]
        wcs = stops[0]["wcs"] if stops and stops[0]["wcs"] not in (0, zero[0]) else 0
        return {"known": list(dict.fromkeys(known)), "holders": k.holders, "from": at(self._from), "again": at(self._again),
                # some tool can't be measured at its change; the changes it can be started at; the change now waiting can be; the offset the program zeroes from
                "whole": any(s["why"] or not s["h"] for s in stops[1:]), "stops": [{"tool": s["tool"], "line": s["line"]} for s in stops[1:60] if not s["why"]], "stop": self._waiting_stop(st, stops), "wcs": self._WCS_NAMES[wcs - 1] if wcs else ""}

    def _longest(self, st: MachineState, stop: dict) -> int:
        """The length offset to go to this change with: the longer one of the tool that comes in and the one that is still in the spindle"""
        z, now = self._table_z(), int(st.tool_in_spindle or 0)
        return now if stop["h"] and now in z and z[now] > z.get(stop["h"], 0.0) else stop["h"]

    def _lift(self, st: MachineState, stop: dict) -> float:
        """How high the tool goes before the rest of a program, inches: clear of the program, inside the machine."""
        k = 25.4 if getattr(self.backend, "ini_is_metric", False) else 1.0
        top = read_axis_limits(getattr(self.backend, "ini_path", None)).get("Z", (-15.0, 15.0))[1]
        length = {0: 0.0, **self._table_z()}.get(self._longest(st, stop), 0.0)
        return min(stop["lift"], (float(top) - float(st.g5x_offset[2]) - float(st.g92_offset[2]) - length) / k - 0.05)

    @staticmethod
    def _does(text: str, upto: int | None = None) -> list[str]:
        """What G-code does, line by line: without messages, N numbers and the numbers of o-words, which move with every line put in."""
        out = (ln if BARE_MOVE.fullmatch(ln) else re.sub(r"\bo\d+", "o", re.sub(r"^\s*N[\d.]+|\([^)]*\)|;.*|\s+", "", ln, flags=re.I), flags=re.I) for ln in text.splitlines()[:upto])
        return [ln.upper() for ln in out if ln]

    def _same_until(self, gcode: str, line: int, info: dict, tool: int) -> int:
        """The line of this tool's change in a program (info) that does the same as gcode up to that line; 0: there is none."""
        does = self._does
        want = does(gcode, line)
        new = str(info.get("gcode") or "")
        return next((s["line"] for s in self._program_stops(info) if s["tool"] == tool and s["h"] and not s["why"] and does(new, s["line"]) == want), 0)

    def _tool_length_action(self, st: MachineState, act: str, req: dict) -> tuple[bool, str]:
        k = self._tool_lengths(st)
        info = self.backend.program_info()
        stops = self._program_stops(info)
        if act == "tool_holders":
            k.holders = bool(req.get("on"))
            self._save_lengths(st)
            return True, "Lengths are kept: the tools stay in their holders" if k.holders else "A length ends when the next tool goes in"
        if act == "tool_stop":
            if not st.tool_change:
                return False, "The machine is not waiting for a tool"
            line = self._waiting_stop(st, stops)
            if not line:
                return False, f"The length of T{int(st.tool_change_number)} can't be set in the middle of this program: the one in the tool table is used"
            stop = next(s for s in stops if s["line"] == line)
            self.runs.ask("measure", stop["tool"])
            self.backend.rewind()
            end = time.monotonic() + 4.0
            while not self._machine_idle(self.backend.poll()):
                if time.monotonic() > end:
                    return False, "The machine did not stop"
                time.sleep(0.05)
            self._from = {"tool": stop["tool"], "line": line, "version": info.get("version")}
            lost = ""
            if self._pending_load:
                # changed while it was cutting: the new program is loaded now, and it goes on at the same change only
                # when all it did before that is still the same
                self.sync_program_to_backend()
                now = self.backend.program_info()
                if now.get("version") != info.get("version"):
                    same = self._same_until(str(info.get("gcode") or ""), line, now, stop["tool"])
                    self._from = {"tool": stop["tool"], "line": same, "version": now.get("version")} if same else None
                    lost = "" if same else f"The program was changed before T{stop['tool']}: the next start is from the beginning"
            k.forget(stop["tool"])
            self._save_lengths(st)
            why = self.air.broken_off()
            if why:
                return False, why
            ok, msg = self.backend.tool_in(stop["tool"], stop["h"])
            return ok, lost or msg
        if not self._machine_idle(st):
            return False, "The machine is running"
        if act == "tool_from":
            line = int(req.get("line") or 0)
            again, self._from, self._again, self.air.broke = self._again, None, None, None
            if line:
                stop = next((s for s in stops if s["line"] == line), None)
                if stop is None or stop["why"]:
                    return False, stop["why"] if stop else "There is no tool change on that line"
                self._from = {"tool": stop["tool"], "line": line, "version": info.get("version")}
                if again:                   # the run was given up: often for a broken cutter
                    k.forget(stop["tool"])
                    self._save_lengths(st)
            return True, f"The next start is at T{self._from['tool']}" if line else "The next start is from the beginning"
        try:
            tool, at = int(req.get("tool")), float(req.get("at") or 0)
        except (TypeError, ValueError):
            return False, "Which tool, and at what height?"
        if not (0 < tool < 1000 and math.isfinite(at) and abs(at) < 40):
            return False, "Which tool, and at what height?"
        if act == "tool_forget":
            k.forget(tool)
            self.setter.other_cutter(tool)
            self._save_lengths(st)
            return True, f"The length of T{tool} is set anew"
        reason = self._motion_safety_reason(st, "set a tool's length")
        if reason:
            return False, reason
        stop = self._stop_of(stops, tool, self._from["line"] if self._from else 0)
        if act == "tool_measure" and not stop["h"]:
            return False, f"This program uses no length for T{tool}: it can't be set"
        if stop["wcs"] and stop["wcs"] != int(st.g5x_index or 1):        # both zero and length count in the program's own offset
            ok, msg = self.backend.select_wcs(stop["wcs"])
            if not ok:
                return False, str(msg)
        ok, msg = self.backend.tool_in(tool, stop["h"])
        if ok and act == "tool_zero":
            ok, msg = self._z_is(at)
        elif ok and act == "tool_measure":
            ok, msg = self.backend.set_tool_length(stop["h"], at * (25.4 if getattr(self.backend, "ini_is_metric", False) else 1.0))
        if not ok:
            return False, str(msg or "The tool's length was not set")
        time.sleep(0.05 if self._is_real(st) else 0)
        now = self.backend.poll()
        z = {0: 0.0, **self._table_z()}.get(stop["h"])
        if z is None:
            return False, f"T{stop['h']} is not in the tool table"
        k.spindle(tool)
        if act == "tool_zero":
            k.zeroed(tool, z, self._z_zero(now))
        else:
            k.measured(tool, z, self._z_zero(now), said=act == "tool_trust")
        self._save_lengths(st)
        return True, {"tool_zero": f"Z is zero where T{tool} touches", "tool_measure": f"T{tool} is measured"}.get(act, f"The length of T{tool} in the tool table is used")

    def _z_is(self, at: float = 0.0, row: int = 0) -> tuple[bool, str]:
        """The tool stands at this height of the program, in inches: 0.02 where it touches a raw top of which so much is faced off. row: the work offset (1: G54); 0: the active one"""
        if not at and not row:
            return self.backend.zero_axis(2)
        k = 25.4 if str(self.backend.poll().program_units or "").lower().startswith("mm") else 1.0          # as G10 reads it
        return self.backend.run_mdi(f"G10 L20 P{row or int(self.backend.poll().g5x_index or 1)} Z{at * k:.5f}")

    def _touch_edge(self, st: MachineState, axis: str, at, index=None) -> tuple[bool, str]:
        """The spindle stands beside the block, a finder touching it: that place is at= in the program, in inches.
        index: the work offset it is for (1: G54), which stays as active or not as it is; None: the active one."""
        row = int(st.g5x_index or 1)
        if index is not None:
            ok, row, err = tool_table_io._parse_whole(index, "WCS index", 1, 9)
            if not ok:
                return False, err
        try:
            v = float(at)
        except (TypeError, ValueError):
            v = math.nan
        if axis not in ("X", "Y") or not math.isfinite(v) or abs(v) > 1000:
            return False, "Which side does it touch?"
        reason = self._motion_safety_reason(st, f"set {axis} zero")
        if reason:
            return False, reason
        k = 25.4 if str(st.program_units or "").lower().startswith("mm") else 1.0          # as G10 reads it
        ok, msg = self.backend.run_mdi(f"G10 L20 P{row} {axis}{v * k:.5f}")
        if ok:
            with self.core._lock:
                self.core._log(f"{axis} set with an edge finder")
                self.core._bump()
            self.core.notify_change()
        return bool(ok), f"{axis} is set" if ok else str(msg or f"{axis} was not set")

    def _use_zero(self, st: MachineState, which: str) -> tuple[bool, str]:
        row = self._zeros_for_part().get(which)
        if not row:
            return False, "There is no such zero kept"
        mm = bool(getattr(self.backend, "ini_is_metric", False))
        if row.get("units") != ("mm" if mm else "inch"):
            return False, "That zero was kept in other units"
        reason = self._motion_safety_reason(st, "set the zero")
        if reason:
            return False, reason
        # G10 reads the program's units; the kept place is in the machine's
        prog_mm = str(st.program_units or "").lower().startswith("mm")
        k = 1.0 if prog_mm == mm else (25.4 if prog_mm else 1 / 25.4)
        idx = int(st.g5x_index or 1)
        ok, msg = self.backend.run_mdi(f"G10 L2 P{idx} X{row['x'] * k:.5f} Y{row['y'] * k:.5f}")
        return bool(ok), ("X and Y zero as last time for this part" if which == "part" else "X and Y zero at the default place") if ok else str(msg or "The zero was not set")

    # ------------------------------------------------------------------ STATUS
    def status_dict(self) -> dict:
        st = self.backend.poll()
        axis_limits = read_axis_limits(getattr(self.backend, "ini_path", None))
        ov_txt = str(st.overtravel or "").upper()
        limits = []
        for idx, ax in ((0, "X"), (1, "Y"), (2, "Z")):
            pos = round(float(st.pos_mach[idx]), 4)
            lo, hi = axis_limits.get(ax, (-15.0, 15.0))
            limits.append({
                "axis": ax,
                "pos": pos,
                "min": round(float(lo), 4),
                "max": round(float(hi), 4),
                "homed": bool(st.homed[idx]),
                "near_limit": bool(pos <= lo + 0.05 or pos >= hi - 0.05),
                "overtravel": ax in ov_txt,
            })
        can_fn = getattr(self.core, "can_status_fn", None)
        can = can_fn() if callable(can_fn) else {
            "connected": False, "interface": "none", "rx_frames": 0, "tx_frames": 0, "nodes_present": [],
        }
        with self.core._lock:
            plc_log = list(self.core.plc_log)
            notice = str(self.core.notice or "")
        wcs = self._WCS_NAMES[max(0, min(8, st.g5x_index - 1))]
        # Servo drives: EtherCAT bus, CiA 402 state, alarm, torque, why E-stop is latched.
        # All of it is in drive_status.py; it never raises and says "no drives (demo)" on the mock.
        import drive_status
        drives = drive_status.for_backend(self.backend, st)
        return {
            "drives": drives,
            "backend": st.backend_name,
            "connected": bool(st.connected),
            "task_mode": str(st.task_mode),
            "interp_state": str(st.interp_state),
            "paused": bool(st.paused),
            "estop": bool(st.estop),
            "machine_on": bool(st.machine_on),
            "all_homed": bool(st.all_homed),
            "servo_per_s": int(st.servo_per_s or 0),
            "units": "mm" if str(st.program_units or "").lower().startswith("mm") else "inch",
            "test_mode": str(self.core.setup_tm or "TM0"),
            "prog_inhibit": str(self.core.setup_pi or "PI0"),
            "optional_stop": bool(st.optional_stop),
            "block_delete": bool(st.block_delete),
            "single_block": bool(self.core.single_block),
            "spindle_dir": str(st.spindle_dir or "STOP"),
            "spindle_rpm": round(float(st.spindle_rpm)),
            "spindle_selector": str(st.spindle_selector or "AUTO"),
            "spindle_brake": str(st.spindle_brake or "AUTO"),
            "coolant_selector": str(st.coolant_selector or "AUTO"),
            "coolant_flood": bool(st.coolant_flood),
            "coolant_mist": bool(st.coolant_mist),
            "tool_in_spindle": int(st.tool_in_spindle or 0),
            "tool_offset": [round(float(v), 4) for v in st.tool_offset],
            "wcs": wcs,
            "g5x_offset": [round(float(v), 4) for v in st.g5x_offset],
            "program_file": str(st.program_file or ""),
            "exec_line": int(st.exec_line or 0),
            "modals": self._active_modal_strings(st),
            "limits": limits,
            "machine_units": "mm" if getattr(self.backend, "ini_is_metric", False) else "inch",     # what the limits are in
            "overtravel": str(st.overtravel or ""),
            "can": {
                "connected": bool(can.get("connected")),
                "interface": str(can.get("interface") or "none"),
                "rx_frames": int(can.get("rx_frames") or 0),
                "tx_frames": int(can.get("tx_frames") or 0),
                "nodes_present": sorted(int(n) for n in (can.get("nodes_present") or [])),
            },
            "plc_log": plc_log,
            "errors": list(st.errors),
            "fault_history": self._faults[-50:],
            "fault_log": str(self._fault_log_path or ""),
            "notice": notice,
        }

    def status_action(self, req: dict) -> dict:
        act = str(req.get("action", "")).strip().lower()
        with self._lock:
            if act == "clear_errors":
                self.backend.clear_errors()
                self.core.set_notice("")
                return {"ok": True, "message": "Cleared active faults", "status": self.status_dict()}
            if act == "clear_log":
                with self.core._lock:
                    self.core.plc_log.clear()
                    self.core._bump()
                self.core.notify_change()
                return {"ok": True, "message": "Cleared PLC log", "status": self.status_dict()}
            return {"ok": False, "message": f"unknown status action '{act}'", "status": self.status_dict()}

    # ------------------------------------------------------------------ AI assistant
    def _on_ai_cad_preview(self, preview: dict | None) -> None:
        with self._ai_lock:
            self._ai_cad_preview = dict(preview) if isinstance(preview, dict) else None
            WebConsole._preview_cache.clear()
            self._cad_rev += 1
            self._ai_rev += 1

    def _on_ai_event(self, ev: dict) -> None:
        if not isinstance(ev, dict):
            return
        kind = str(ev.get("kind") or "")
        act = ev.get("action") if kind == "action" else None
        if isinstance(act, dict) and act.get("ok") and act.get("opened_in_crt"):
            with self._lock:
                if not self._machine_idle(self.backend.poll()):
                    self._pending_load = True
        with self._ai_lock:
            if kind == "level":                    # ten a second, and only for ai_now()
                self._ai_now["level"] = round(float(ev.get("level") or 0.0), 2)
                return
            if kind in ("heard", "doing"):
                self._ai_now.update({"heard": str(ev.get("text") or "")} if kind == "heard" else {k: ev.get(k) or v for k, v in (("lines", []), ("reply", ""), ("note", ""), ("words", 0))})
                return
            if kind == "state":
                self._ai_now = {}
                st_name = str(ev.get("state") or "IDLE")
                if st_name == "BUSY":
                    self._ai_live_thought = ""
                    self._ai_live_reply = ""
                elif st_name == "IDLE":
                    self._ai_live_thought = ""
                    self._ai_live_reply = ""
            elif kind == "thought_delta":
                self._ai_live_thought = (self._ai_live_thought + str(ev.get("text") or ""))[-8000:]
            elif kind == "reply_delta":
                self._ai_live_reply = (self._ai_live_reply + str(ev.get("text") or ""))[-8000:]
            elif kind == "result":
                self._ai_live_thought = ""
                self._ai_live_reply = ""
            if kind not in ("level",):
                entry = {"ts": time.strftime("%H:%M:%S"), "kind": kind}
                if "message" in ev:
                    entry["message"] = str(ev.get("message") or "")
                elif "text" in ev and kind != "thought_delta" and kind != "reply_delta":
                    entry["message"] = str(ev.get("text") or "")
                elif "state" in ev:
                    entry["message"] = f"State -> {ev.get('state')}"
                elif "action" in ev and isinstance(ev["action"], dict):
                    a = ev["action"]
                    entry["message"] = f"{a.get('tool', 'action')}: {a.get('message', '')}"
                if "message" in entry:
                    self._ai_events.append(entry)
                    if len(self._ai_events) > 120:
                        self._ai_events = self._ai_events[-120:]
            if kind == "action":
                WebConsole._preview_cache.clear()
            if kind in ("thought_delta", "reply_delta"):
                if time.monotonic() - self._ai_told < 0.4:          # each number makes every page ask for the whole chat
                    return
                self._ai_told = time.monotonic()
            self._ai_rev += 1

    def _ensure_ai(self):
        with self._ai_lock:
            if self._ai_svc is not None:
                return self._ai_svc
            try:
                from ai_bridge import AiCamBridge  # noqa: E402
                from voice_assistant import VoiceAssistantService  # noqa: E402

                self._ai_bridge = AiCamBridge(
                    self.backend,
                    enable_http=False,
                    core=self.core,
                    cad_preview_cb=self._on_ai_cad_preview,
                )
                svc = VoiceAssistantService(bridge=self._ai_bridge, core=self.core)
                svc.dev_mode = False
                # (a G-code program is not in the control's blocks: those are still of the conversational one before it)
                svc.proxy.loaded = self._loaded_design
                svc.on_event = self._on_ai_event
                self._ai_svc = svc
                self._ai_error = ""
                return svc
            except ImportError as exc:      # something it needs is not installed: the page works without it
                if not self._ai_error:
                    print(f"[convomill-web] no assistant: {exc} (it needs python3-requests, and a key or a login: see the README)", flush=True)
                self._ai_error = "The assistant is not set up on this computer"
                return None
            except Exception as exc:  # noqa: BLE001
                self._ai_error = str(exc)
                return None

    @staticmethod
    def _held_model(svc) -> dict | None:
        """a part the assistant wrote as Python, for the page to build (part_python.py)"""
        from part_python import fresh  # noqa: E402
        m = fresh(svc.proxy.model)
        return {k: m[k] for k in ("id", "name", "units", "material", "stock", "python")} | {"prompt": str((m["request"] or {}).get("text") or "")[:300]} if m else None

    def _loaded_design(self) -> dict | None:
        """all that is kept with the loaded program, its Python and the list of its cuts too: what the assistant is told of it"""
        try:
            raw = json.loads(self._part_path()[1].read_text(encoding="utf-8"))
        except (AttributeError, OSError, ValueError):
            return None
        return raw if isinstance(raw, dict) else None

    @staticmethod
    def _held_plan(svc) -> dict | None:
        """how the loaded part is to be cut instead, for the page to make (plan_change.py)"""
        from plan_change import fresh  # noqa: E402
        p = fresh(getattr(svc.proxy, "plan", None))
        return {k: v for k, v in p.items() if k != "at"} if p else None

    def ai_now(self, off: str = "") -> dict:
        """What the assistant hears, thinks and makes at this moment: small, for a page that asks several times a second while it is at work."""
        if off or self._ai_svc is None:
            return {"state": "IDLE"}
        with self._ai_lock:
            now = self._ai_now
            return {"state": self._ai_svc.state, "talk": self._ai_svc.talk_id, "level": now.get("level"), "heard": now.get("heard", ""), "thought": self._ai_live_thought[-3000:], "lines": now.get("lines", []),
                    "reply": (now.get("reply") or self._ai_live_reply)[-3000:], "note": now.get("note", ""), "words": now.get("words", 0)}

    def ai_dict(self, off: str = "") -> dict:
        """off: why this page may not use it, for who only looks"""
        svc = None if off else self._ensure_ai()
        if svc is None:
            return {
                "available": False,
                "error": off or self._ai_error or "AI service unavailable",
                "state": "IDLE",
                "has_api_key": False,
                "provider": "",
                "providers": [],
                "model": "",
                "path_mode": "auto",
                "active_session": None,
                "sessions": [],
                "turns": [],
                "events": [],
                "live_thought": "",
                "live_reply": "",
                "recordings": [],
                "undo_depth": 0,
                "version": self._ai_rev,
            }
        import ai_keys  # noqa: E402
        from claude_client import MODEL as CLAUDE_MODEL, find_claude  # noqa: E402
        from claude_key import MODEL as KEY_MODEL, MODELS as KEY_MODELS  # noqa: E402
        from voice_assistant import DEFAULT_PTT_MODEL, list_ptt_recordings, resolve_gemini_api_key  # noqa: E402

        key_model = str((svc.cfg or {}).get("claude_key_model") or KEY_MODEL)
        keys = {"claude": ai_keys.says("claude", ai_keys.claude_key()), "gemini": ai_keys.says("gemini", resolve_gemini_api_key())}

        records = svc.session_store.read_session_records(svc.active_session_id, full=False)
        turns = [r for r in records if r.get("type") in ("turn", "summary")]
        with self._ai_lock:
            live_thought = self._ai_live_thought
            live_reply = self._ai_live_reply
            events = list(self._ai_events[-40:])
            rev = self._ai_rev
        with self.core._lock:
            undo_depth = len(self.core._voice_undo_stack)
        recs = [p.name for p in list_ptt_recordings(limit=10)]
        return {
            "available": True,
            "error": "",
            "state": str(svc.state or "IDLE"),
            "has_api_key": bool(svc.has_api_key()),
            "provider": (svc.cfg or {}).get("ai_provider") if (svc.cfg or {}).get("ai_provider") in ("claude", "claude_key") else "gemini",
            "providers": [
                {"id": "gemini", "name": str((svc.cfg or {}).get("ptt_model") or DEFAULT_PTT_MODEL), "ok": bool(svc.has_api_key())},
                {"id": "claude", "name": str((svc.cfg or {}).get("claude_model") or CLAUDE_MODEL), "ok": bool(find_claude())},
                {"id": "claude_key", "name": key_model, "ok": keys["claude"]["set"]},
            ],
            "keys": keys,                       # never a key itself: whether there is one, its last four characters, and whether it is fixed by the environment
            "key_model": key_model,
            "key_models": [{"id": m, "words": w} for m, w in KEY_MODELS.items()],
            "costs": svc.ptt_client.spent.says(Path(str(self.backend.program_info().get("title") or "")).stem.upper(), str(svc.active_session_id or "")),
            "model": str((svc.cfg or {}).get("ptt_model") or DEFAULT_PTT_MODEL),
            "path_mode": str(svc.path_mode or "auto"),
            "model_part": self._held_model(svc),
            "change_plan": self._held_plan(svc),
            "active_session": svc.get_active_session_meta(),
            "sessions": svc.list_sessions(limit=30),
            "turns": turns[-60:],
            "events": events,
            "live_thought": live_thought,
            "live_reply": live_reply,
            "recordings": recs,
            "undo_depth": undo_depth,
            "undo_turn": svc.changed_turn[1] if undo_depth and svc.changed_turn and svc.changed_turn[0] == svc.active_session_id else None,
            "version": rev,
        }

    def _ai_keys(self, svc, act: str, req: dict) -> tuple[bool, str]:
        """Keys and cost: the actions of AI_KEYS. Nothing of a key is ever in what it says."""
        import ai_keys  # noqa: E402
        import claude_key  # noqa: E402
        import voice_assistant as va  # noqa: E402
        which = str(req.get("which") or "")
        if act in ("key", "key_try") and which not in ai_keys.ENV:
            return False, "Which key?"
        model = str((svc.cfg or {}).get("claude_key_model") or claude_key.MODEL)
        ok, msg, name = True, "", {"claude": "Claude", "gemini": "Gemini"}.get(which, "")
        if act == "key":
            key = req.get("key")
            key = key.strip() if isinstance(key, str) else key
            why = "The key is set where the console is started, and is changed there" if ai_keys.from_env(which) else ai_keys.why_not(which, key) if key != "" else ""
            if why:
                return False, why
            try:
                (ai_keys.save_claude_key if which == "claude" else va.save_gemini_api_key)(key)
            except OSError as exc:
                return False, f"The key could not be kept: {exc.strerror}"
            msg = f"The {name} key is set. Try it" if key else f"The {name} key is taken out"
        elif act == "key_try":
            key = ai_keys.claude_key() if which == "claude" else va.resolve_gemini_api_key()
            if not key:
                return False, "There is no key to try"
            ok, why = claude_key.try_key(key, model, svc.ptt_client.spent) if which == "claude" else claude_key.try_gemini(key, str((svc.cfg or {}).get("ptt_model") or va.DEFAULT_PTT_MODEL))
            msg = why or "The key works"
        elif act == "key_model":
            if str(req.get("model") or "") not in claude_key.MODELS:
                return False, "There is no such model here"
            svc.cfg["claude_key_model"] = str(req["model"])
            va.save_voice_config(svc.cfg)
            msg = f"With your key: {claude_key.MODELS[req['model']]}"
        elif act == "key_limit":
            why = svc.ptt_client.spent.set_limit(req.get("dollars"))
            ok, msg = not why, why or ("It asks once a month comes to that" if req.get("dollars") else "No limit")
        with self._ai_lock:
            self._ai_rev += 1
        return ok, msg

    def ai_action(self, req: dict) -> dict:
        act = str(req.get("action", "")).strip().lower()
        svc = self._ensure_ai()
        if svc is None:
            return {"ok": False, "message": self._ai_error or "AI service unavailable", "ai": self.ai_dict()}
        ok = True
        msg = ""
        if act == "send":
            text = str(req.get("text", "") or "").strip()
            images = []
            if req.get("image") is not None:
                from claude_client import check_image  # noqa: E402
                image, why = check_image(req["image"])
                if image is None:
                    return {"ok": False, "message": why, "ai": self.ai_dict()}
                images, text = [image], text or "Make this part."
            if not text:
                return {"ok": False, "message": "Enter a prompt or machining command first", "ai": self.ai_dict()}
            import ai_keys  # noqa: E402
            if ai_keys.has_key(text):
                return {"ok": False, "message": "There is a key in that text, so it was not sent. A key goes under Keys and cost", "ai": self.ai_dict()}
            if svc.state == "BUSY":
                return {"ok": False, "message": "Assistant is busy — STOP or wait for it to finish", "ai": self.ai_dict()}
            over = svc.ptt_client.spent.over() if (svc.cfg or {}).get("ai_provider") == "claude_key" else None
            if over and req.get("go_on") is not True:
                return {"ok": False, "over": over, "message": f"This month's limit of ${over['limit']:.2f} is reached: ${over['spent']:.2f} spent", "ai": self.ai_dict()}
            svc.ptt_client.go_on = bool(over)
            mode = str(req.get("mode", "") or "").strip().lower()
            if mode == "cad":
                mode = "cad_cam"
            if mode in ("auto", "dictate", "cad_cam"):
                svc.path_mode = mode
            svc.submit_text_command(text, images)
            msg = "Submitted"
        elif act == "model_take":           # of two pages only one builds it
            m = svc.proxy.model
            ok = bool(m and m["id"] == str(req.get("id") or ""))
            if ok:
                self._taken_model, svc.proxy.model = m, None
            msg = "Building it" if ok else "Another page builds it, or it is out of date"
        elif act == "plan_take":            # (the same for a change of how it is cut)
            p = getattr(svc.proxy, "plan", None)
            ok = bool(p and p["id"] == str(req.get("id") or ""))
            if ok:
                svc.proxy.plan = None
            msg = "Changing it" if ok else "Another page changes it, or it is out of date"
        elif act == "cancel":
            talk = req.get("talk")             # what somebody said there is taken back: not what another page has begun since
            cancelled = svc.cancel_current() if talk is None or talk == svc.talk_id else False
            ok = True
            msg = "Cancelled" if cancelled else "Nothing active to stop"
        elif act == "mode":
            mode = str(req.get("mode", "") or "").strip().lower()
            if mode == "cad":
                mode = "cad_cam"
            if mode not in ("auto", "dictate", "cad_cam"):
                return {"ok": False, "message": f"Invalid AI mode '{mode}'", "ai": self.ai_dict()}
            svc.path_mode = mode
            with self._ai_lock:
                self._ai_rev += 1
            msg = f"AI mode: {mode.upper()}"
        elif act == "provider":
            want = str(req.get("provider", "") or "").strip().lower()
            if want not in ("gemini", "claude", "claude_key"):
                return {"ok": False, "message": f"Unknown assistant '{want}'", "ai": self.ai_dict()}
            import ai_keys  # noqa: E402
            if want == "claude_key" and not ai_keys.claude_key():
                return {"ok": False, "message": "Put in the key first", "ai": self.ai_dict()}
            if svc.state != "IDLE":
                return {"ok": False, "message": "The assistant is busy: stop it first", "ai": self.ai_dict()}
            from voice_assistant import save_voice_config  # noqa: E402
            svc.cfg["ai_provider"] = want
            save_voice_config(svc.cfg)
            with self._ai_lock:
                self._ai_rev += 1
            msg = {"claude": "The assistant is Claude, on this computer's Claude login", "claude_key": "The assistant is Claude, with your own key"}.get(want, "The assistant is Gemini")
        elif act in AI_KEYS:
            ok, msg = self._ai_keys(svc, act, req)
        elif act == "dictate_start":
            ok, msg = svc.start_dictation()
            return {"ok": ok, "talk": svc.talk_id if ok else 0, "message": msg, "ai": self.ai_dict()}
        elif act == "dictate_stop":
            said, why = svc.stop_dictation(int(req["talk"]) if isinstance(req.get("talk"), int) else 0)
            return {"ok": bool(said), "said": said, "message": why or "Heard", "ai": self.ai_dict()}
        elif act == "ptt_start":
            ok = bool(svc.start_ptt())
            msg = "Listening..." if ok else "Microphone capture unavailable on this machine"
        elif act == "ptt_stop":
            svc.stop_ptt_and_process()
            msg = "Processing voice clip..."
        elif act == "replay":
            name = str(req.get("name", "") or "").strip()
            from voice_assistant import list_ptt_recordings  # noqa: E402
            target = None
            if name:
                for p in list_ptt_recordings(limit=20):
                    if p.name == name:
                        target = p
                        break
            ok = bool(svc.replay_recording(target))
            msg = "Replaying voice clip..." if ok else "No saved voice recording available"
        elif act == "new_session":
            meta = svc.new_session(str(req.get("title", "") or ""))
            msg = f"New chat: {meta.get('title', 'New Chat')}"
        elif act == "switch_session":
            sid = str(req.get("id", "") or "").strip()
            meta = svc.switch_session(sid)
            if meta is None:
                return {"ok": False, "message": "Session not found", "ai": self.ai_dict()}
            msg = f"Switched to {meta.get('title', sid)}"
        elif act == "compact":
            out = svc.compact_current_session()
            msg = str(out.get("message") or "Compacted session")
        elif act == "undo":
            with self._lock:
                res = self.core.undo_program_edit()
                ok = bool(res.get("ok"))
                msg = str(res.get("message") or ("Undone" if ok else "Nothing to undo"))
                if ok and not self._machine_idle(self.backend.poll()):
                    self._pending_load = True
                if ok:                               # the block and the model on disk are the ones before, too
                    svc.changed_turn = None
                    self._ai_cad_preview = None
                    self._cad_rev += 1
                with self._ai_lock:
                    self._ai_rev += 1
        else:
            return {"ok": False, "message": f"unknown AI action '{act}'", "ai": self.ai_dict()}
        return {"ok": ok, "message": msg, "ai": self.ai_dict()}

    # ------------------------------------------------------------------ commands
    def command(self, cmd: str, value=None) -> dict:
        fast = FAST_STOPS.get((cmd or "").strip().lower())
        self.alerts.pressed((cmd or "").strip().lower())
        if fast:
            if fast == "abort":
                self.runs.ask("reset")          # before it stands still: standing where the program ends it would count as finished
                self.air.log.ask("reset")
            self._stop_now(fast)        # out before the console lock; the normal path follows
            if (self.check.busy or any(f.busy for f in self.finders)) and fast != "estop":
                return {"ok": True, "message": "Stopped"}         # it ends its own cycle
        if (cmd or "").strip().lower() == "simulate" and value is not False:
            self.core.dry_run_timeline()        # the times of a long program take a while: worked out before the lock, and kept
        with self._lock:
            st = self.backend.poll()
            in_sim, sim_active, sim_held = self._sim_flags(st)
            core = self.core
            c = (cmd or "").strip().lower()
            if c == "estop":
                # The on-screen E-STOP only latches; POWER re-arms.
                core.set_estop(True)
                return {"ok": True, "message": "E-STOP"}
            if c == "power":
                if st.estop or not st.machine_on:
                    core.clear_estop_hold()
                    seen = self._fault_total
                    ok = self.backend.machine_on(True)
                    if ok:
                        return {"ok": True, "message": "POWER ON"}
                    self._collect_faults()
                    fault = self._drive_fault() if self._fault_total > seen else ""
                    return {"ok": False, "message": f"POWER ON FAILED: {fault}" if fault else "POWER ON FAILED (CHECK E-STOP)"}
                self.backend.machine_on(False)
                return {"ok": True, "message": "POWER OFF"}
            if c == "home":
                reason = self._home_block_reason(st)
                if reason:
                    return {"ok": False, "message": reason}
                # value: True or {"confirm": true} once the operator has answered the question
                confirmed = value is True or (isinstance(value, dict) and value.get("confirm") is True)
                ask = self._home_confirm(st, confirmed)
                if ask:
                    return ask
                return {"ok": bool(self.backend.home_all()), "message": "HOMING"}
            if c == "cycle_start":
                reason = action_block_reason("cycle_start", st, dry_run=in_sim and not st.tool_change,
                                             dry_run_active=sim_active, dry_run_paused=sim_held)
                if reason:
                    return {"ok": False, "message": reason}
            with_probe = self._hinders(st, rest=isinstance(value, dict) and (value.get("from") or False)) if c == "cycle_start" and not in_sim else ""
            if with_probe:
                return {"ok": False, "message": with_probe}
            want = value if isinstance(value, dict) else {}
            if c == "cycle_start" and st.tool_change and not self.backend.tool_change_here:
                return {"ok": False, "message": "LinuxCNC's own window asks for this tool: put it in, then press Continue or OK there"}
            if c == "cycle_start" and not in_sim:
                # A page can be behind: it says what it means. {"resume": true}: go on with a cut that waits.
                # {"prog_version": n}: start the program it shows. Neither is ever taken for the other.
                if not self._machine_idle(st) or st.tool_change:
                    if not want.get("resume"):
                        return {"ok": False, "message": "A cut is stopped or waiting for a tool: look at it, then go on"}
                    turned = self.turns.may_go_on(st)
                    if turned:
                        return {"ok": False, "message": turned}
                else:
                    if want.get("resume"):
                        return {"ok": False, "message": "The cut has ended: there is nothing to continue"}
                    if "prog_version" not in want:
                        return {"ok": False, "message": "This page does not say which program it shows: load the page again"}
                    if self._ai_svc is not None and self._ai_svc.state == "BUSY":
                        return {"ok": False, "message": "The assistant is working on the program: wait for it"}
                    if int(want.get("prog_version") or -1) != int(self.backend.program_version()) or self._pending_load:
                        return {"ok": False, "message": "The program has changed: look at it again"}
                    if self._from and self._from["version"] == self.backend.program_version() and "from" not in want and time.monotonic() - self._from_asked > 6:
                        self._from_asked = time.monotonic()
                        return {"ok": False, "message": f"The run was ended to measure T{self._from['tool']}: the new page goes on from there. Press again to start from the beginning"}
            if c == "cycle_start" and self._machine_idle(st) and not st.tool_change and not sim_active:
                self._kept_at = -math.inf
                if self._kept_back():
                    return {"ok": False, "message": self._kept[1]}
            if c == "cycle_start":
                if not (st.paused or st.tool_change) and st.interp_state == "IDLE":
                    shown = str(self.backend.program_info().get("gcode") or "")
                    ok_ld, msg_ld = self.sync_program_to_backend()
                    if not ok_ld:
                        return {"ok": False, "message": msg_ld or "Fix the program before running"}
                    now = str(self.backend.program_info().get("gcode") or "")
                    if not in_sim and now != shown and self._does(now) != self._does(shown):
                        return {"ok": False, "message": "The program has changed: look at it again"}
                    if not in_sim:
                        self.backend.axis_again()
                        end = time.monotonic() + 1.5
                        while self.backend.axis_opens and time.monotonic() < end:
                            time.sleep(0.05)
                        if self.backend.axis_opens:
                            return {"ok": False, "message": "Axis is still opening this program, or asks something: look at its window, then press again"}
                    if not in_sim and not self.backend.tool_change_waits and len({s["tool"] for s in self._program_stops(self.backend.program_info())}) > 1:
                        return {"ok": False, "message": "This machine does not wait at a tool change: the next cut would start with the tool before. "
                                                        "How to make it wait: docs/beside-your-linuxcnc.md, The tool change. Until then run one tool at a time"}
                    why = None if in_sim else self.before.look(st, want)
                    if why:
                        return why
                    first = None if in_sim else self.turns.before_start(st, want) or self.air.start(self.backend.poll(), want)        # in the air, or for real at the real heights
                    if first:
                        return first
                    far = "" if in_sim or "air" in want else outside(self, self.backend.poll(), int(want.get("from") or 0))
                    far = far or ("" if in_sim else self.turns.shut(st, int(want.get("from") or 0)))
                    if far:
                        return {"ok": False, "message": far}
                    self.backend.ask_tools = bool(want.get("tools")) and not in_sim
                    if want.get("from") and not in_sim:
                        info = self.backend.program_info()
                        stop = next((s for s in self._program_stops(info) if s["line"] == int(want["from"])), None)
                        if stop is None:
                            return {"ok": False, "message": "The program has changed: look at it again"}
                        rest, why = rest_of(str(info.get("gcode") or ""), stop["line"], stop["at"], self._lift(now_st := self.backend.poll(), stop), longest=self._longest(now_st, stop))
                        if rest is None:
                            return {"ok": False, "message": why}
                        self.backend.start_at(int(want["from"]), rest)
                        self._run_said = {"from": stop["line"], "from_tool": stop["tool"], "plan": want.get("plan"), "material": want.get("material"), "work": want.get("work")}
                    else:
                        self._run_said = {"from": 0, "plan": want.get("plan"), "material": want.get("material"), "work": want.get("work")}
                if not in_sim and not (st.paused or st.tool_change):
                    with core._lock:
                        if core.mode not in ("AUTO", "SINGLE", "START", "JOG"):
                            core._set_mode("AUTO")
                            core._bump()
                ok = core.cycle_start()
                self.backend.start_at(0, "")
                if ok and not in_sim:
                    self._from = self._again = None
                return {"ok": bool(ok), "message": core.notice or ("CYCLE START" if ok else "CYCLE START BLOCKED")}
            if c == "motion_stop":
                if fast and st.paused and not in_sim:
                    return {"ok": True, "message": "MOTION STOP"}   # the stop channel's pause got there first
                reason = action_block_reason("motion_stop", st, dry_run=in_sim, dry_run_active=sim_active, dry_run_paused=sim_held)
                if reason:
                    return {"ok": False, "message": reason}
                return {"ok": bool(core.motion_stop()), "message": "MOTION STOP"}
            if c == "reset":
                core.reset_dry_run()
                self.runs.ask("reset")
                self.air.log.ask("reset")
                info = self.backend.program_info()
                # a run given up can start again at its tool. The stop channel has ended it by now.
                if not in_sim and self._ran[2] == info.get("version") and time.monotonic() - self._ran[0] < 1.5:
                    stops = self._program_stops(info)
                    last = next((s for s in reversed(stops) if s["line"] <= self._ran[1]), None)
                    self._again = {"tool": last["tool"], "line": last["line"], "version": info.get("version")} if last and last is not stops[0] and not last["why"] else None
                    if last is not None and last is stops[0]:          # a given-up run often means a broken cutter: its length is asked for
                        self._tool_lengths(st).forget(last["tool"])
                        self._save_lengths(st)
                    self._ran = (-9.0, 0, None)
                if st.program_file or st.interp_state != "IDLE":
                    self.backend.rewind()
                self._collect_faults()          # into the history before the current list is cleared
                self.backend.clear_errors()
                return {"ok": True, "message": "RESET"}
            if c == "simulate":
                want = bool(value)
                if want:
                    if st.interp_state != "IDLE":
                        return {"ok": False, "message": f"Cannot simulate while the machine is {st.interp_state} — RESET first"}
                    if self._is_real(st):
                        # SIMULATE never moves the machine, so nothing may stay moving into it:
                        # stop every jog (a held one and a step under way)
                        with self._jog_lock:
                            self._jog_hold.clear()
                        for a in (0, 1, 2):
                            self.backend.jog_stop(a)
                    if core.setup_tm != "TM3":
                        self._live_test_mode = core.setup_tm
                    with core._lock:
                        if core.mode in ("START", "MENU", "GRAPHICS"):
                            core._set_mode("AUTO")
                    core.set_test_mode("TM3")
                    return {"ok": True, "message": "SIMULATE (TM3 ALL INHIBIT)"}
                core.reset_dry_run()
                core.set_test_mode(self._live_test_mode if self._live_test_mode != "TM3" else "TM0")
                return {"ok": True, "message": "LIVE"}
            if c == "sim_pause":
                # the space bar: hold a running simulation, else go on (or start). Never the machine.
                if not in_sim:
                    return {"ok": False, "message": "Not in SIMULATE any more: nothing was started"}
                return self.command("motion_stop" if sim_active and not sim_held else "cycle_start")
            if c == "sim_seek":
                if not in_sim:
                    return {"ok": False, "message": "TIME works in SIMULATE"}
                ok = core.seek_dry_run(float(value or 0))
                return {"ok": ok, "message": "SIMULATE AT " + str(round(float(value or 0) * 100)) + "%" if ok else "NO TOOLPATH LOADED"}
            if c == "feed":
                if in_sim:
                    return {"ok": True, "message": f"SIM SPEED {core.set_dry_run_speed_pct(value):g}%"}
                pct = int(value)
                core.set_override(feed=max(0, min(150, pct)))
                return {"ok": True, "message": f"FEED {pct}%"}
            if c == "spindle":
                core.set_override(spindle=max(50, min(120, int(value))))
                return {"ok": True, "message": f"SPINDLE {int(value)}%"}
            if c == "rapid":
                pct = int(value)
                return {"ok": bool(self.backend.set_rapid_override(pct)), "message": f"RAPID {pct}%"}
            if c == "single_block":
                core.set_single_block(bool(value))
                return {"ok": True, "message": "SINGLE BLOCK " + ("ON" if value else "OFF")}
            return {"ok": False, "message": f"unknown command '{cmd}'"}


def _own_host(host: str) -> bool:
    """Whether this address can only mean this computer or its network. A name with dots in it can be anybody's, and be made to
    point here: a page from there could then read and command this service as if it were its own."""
    name = host.strip().lower()
    name = name[1:].split("]")[0] if name.startswith("[") else name.rsplit(":", 1)[0] if name.count(":") == 1 else name
    if not name or "." not in name or name.endswith((".local", ".localhost")):
        return True
    try:
        ipaddress.ip_address(name)
        return True
    except ValueError:
        return name in {q.strip().lower() for q in os.environ.get("DP_WEB_HOSTS", "").split(",") if q.strip()} | {socket.getfqdn().lower()}


def refused(method: str, headers) -> tuple[int, str] | None:
    """Why a request is not answered, or None. This keeps out other web pages that are open on a computer which can reach this one;
    who the person is, is login.py's."""
    host, origin = str(headers.get("Host") or ""), headers.get("Origin")
    if not _own_host(host):
        return 403, "This service does not answer to that name. Use its IP address, or put the name in DP_WEB_HOSTS"
    if origin is not None and urllib.parse.urlsplit(origin).netloc.lower() != host.lower():
        return 403, "This request came from another web page"
    if method == "POST" and str(headers.get("Content-Type") or "").split(";")[0].strip().lower() != "application/json":
        return 415, "Send application/json"
    return None


def _page_policy() -> str:
    """Only the console's own files run as scripts in its pages, and only it is talked to: what came in with somebody's program or drawing
    can't act as the page, even where a page showed it unescaped. A part's Python runs in a sandboxed frame (page/part-engine/part_engine.js) that is under
    this policy too: so the one script in that frame is named by its hash, what Python needs to run is let in, and the two hosts its files come from."""
    try:
        frame = re.search(r"<script>(.*?)</script>", folders.page_file("part_engine.js").read_text(encoding="utf-8"), re.S)
    except FileNotFoundError:           # (in the online copy, where nothing is served from here)
        frame = None
    mark = f" 'sha256-{base64.b64encode(hashlib.sha256(frame[1].encode('utf-8')).digest()).decode('ascii')}'" if frame else ""
    return (f"default-src 'self'; script-src 'self' blob: 'unsafe-eval' 'wasm-unsafe-eval'{mark}; worker-src 'self' blob:; connect-src 'self' https://cdn.jsdelivr.net https://files.pythonhosted.org; "
            "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; frame-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'")


def make_handler(app: WebConsole, who: login.Login | None = None):
    """who: the login, with its password file. Without one no password can be set: only a machine that can't move is open then."""
    policy = _page_policy()
    files = page_files.PageFiles()
    gate = who or login.Login(app.backend)

    class Handler(login.Gate, BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        page = files
        login = gate            # every request passes it before do_GET or do_POST: what is not on its lists takes the password

        def log_message(self, *_a):
            pass

        disable_nagle_algorithm = True      # (an answer of two small pieces waited up to 40 ms for the other side's word on the first)

        def _send(self, code: int, ctype: str, body: bytes, keep: str = "no-store", **more: str) -> None:
            if keep == "no-store" and len(body) > page_files.LONG and page_files.far(self):       # what the machine says: packed on its way to another computer
                body, more = page_files.pack(body, 1), {**more, "Content-Encoding": "gzip"}
            self.send_response(code)
            for k, v in {"Content-Type": ctype, **({"Content-Length": str(len(body))} if code != 304 else {}), "Cache-Control": keep, "X-Content-Type-Options": "nosniff", **more}.items():
                self.send_header(k, v)
            if ctype.startswith("text/html"):
                self.send_header("Content-Security-Policy", policy)
            self.end_headers()
            self.wfile.write(body)

        def _json(self, obj, code: int = 200, short: bool = False) -> None:
            many = isinstance(obj, dict) and isinstance(obj.get("result"), dict) and len(obj["result"].get("segments") or ()) >= 5000
            if not many or not getattr(self, "server", None) or self.request_version != "HTTP/1.1":
                return self._send(code, "application/json", _as_json(obj, short))
            parts, packs = long_work.json_parts(obj, short), page_files.far(self)         # the moves of a long program: sent as they are written out
            self.send_response(code)
            for k, v in {"Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Transfer-Encoding": "chunked", **({"Content-Encoding": "gzip"} if packs else {})}.items():
                self.send_header(k, v)
            self.end_headers()
            for piece in long_work.chunks(long_work.packed(parts) if packs else parts):
                self.wfile.write(piece)

        def _refused(self, method: str) -> bool:
            why = refused(method, self.headers)
            if why:
                self.close_connection = True        # what was sent stays unread: nothing more on this connection
                self._json({"ok": False, "message": why[1]}, why[0])
            return bool(why)

        def do_GET(self):  # noqa: N802
            if self._refused("GET"):
                return None
            path = self.path.split("?", 1)[0]
            if path == "/api/events":
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Connection", "keep-alive")
                self.end_headers()
                seq, had = -1, None
                ping = lambda: b"event: ping\ndata: %.4f\n\n" % time.monotonic()  # noqa: E731    (the page sends it back with its next order: late_order.py)
                changes = urllib.parse.urlsplit(self.path).query == "changes=1"      # (link.js puts them together again)
                try:
                    while not self.login_ended():
                        prev_seq = seq
                        if had:
                            new_seq, js, had = app.wait_change(seq, 2.0, had)
                            seq = new_seq
                            if js != "{}":
                                self.wfile.write(b"event: change\ndata: " + js.encode("utf-8") + b"\n\n")
                            else:
                                self.wfile.write(ping())
                            self.wfile.flush()
                            continue
                        fresh = app.fresh()             # (before the state is taken: what is said to be of now has to be)
                        new_seq, js = app.wait_state(seq, 2.0)
                        if new_seq == seq:
                            self.wfile.write(ping())         # so that a page can tell silence from quiet
                        else:
                            seq = new_seq
                            out_js = js
                            if prev_seq == -1 and js and js.startswith("{"):
                                try:
                                    obj = json.loads(js)
                                    obj["t"] = round(time.monotonic(), 4)
                                    obj["fresh"] = fresh
                                    out_js = json.dumps(obj, separators=(",", ":"))
                                    if changes:         # from here on only what is another than in this one
                                        had = {k: json.dumps(v, separators=(",", ":")) for k, v in obj.items()}
                                except Exception:
                                    out_js = js
                            self.wfile.write(b"data: " + out_js.encode("utf-8") + b"\n\n")
                        self.wfile.flush()
                except (BrokenPipeError, ConnectionResetError, OSError):
                    self.close_connection = True
                return
            if path == "/api/catalog":
                with app._lock:
                    obj = app.catalog_list()
                return self._json(obj)      # serialised and sent with the lock released
            if path == "/api/catalog/preview":
                q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
                name = (q.get("name") or [""])[0]
                with self.turn() as go:
                    if not go:
                        return self._json({"ok": False, "error": "Too many programs are being looked at: try again in a minute, or log in"})
                    # (G-code is only read: seconds for a long one, and the console goes on meanwhile. The conversational kind goes through the translator)
                    with app._previews if name.lower().endswith((".ngc", ".nc", ".tap")) else app._lock:
                        obj = app.catalog_preview(name, "cuts" in q)
                return self._json(obj)      # serialised and sent with the lock released
            if path == "/api/catalog/small":
                q = {k: v[0] for k, v in urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).items()}
                with app._lock:
                    got = app.small.picture(q.get("name", ""), q["v"]) if "v" in q else app.small.asked(q.get("name", ""))
                if isinstance(got, dict):
                    return self._json(got)
                return self._send(200, "image/png", got, page_files.FOR_GOOD) if got else self._send(404, "text/plain", b"not found")
            if path == "/api/catalog/pack":
                q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
                return self._json(app.catalog_pack((q.get("name") or [""])[0]))
            if path == "/api/editor":
                with app._lock:
                    obj = app.editor_dict()
                return self._json(obj)      # serialised and sent with the lock released
            if path == "/api/program":
                moves = app.program_moves()
                with app._lock:
                    obj = app.program_dict(moves)
                short = urllib.parse.urlsplit(self.path).query == "short=1"           # (page/program/moves.js)
                if short and not obj["is_dp"]:
                    del obj["lines"]        # they are the lines of its G-code
                self._json(obj, short=short)            # serialised and sent with the lock released
                del obj                     # (the moves go last, some at a time: long_work.Many)
                return None
            if path == "/api/part":
                with app._lock:
                    obj = app.part_dict()
                return self._json(obj)
            if path == "/api/part/sides":
                with app._lock:
                    obj = app.part_sides()
                return self._json(obj)
            if path in tuple(f"/api/part/{kind}" for kind in DRAWINGS):          # (as plain bytes: a browser must not open an SVG as a page of this site)
                kind = path.rsplit("/", 1)[1]
                body = app.part_drawing(kind)
                return self._send(200, "application/octet-stream", body) if body is not None else self._send(404, "text/plain", f"no {kind.upper()} file".encode())
            if path == "/api/classic":
                with app._lock:
                    obj = classic.screen(app)
                return self._json(obj)
            if path == "/api/tools":
                with app._lock:
                    obj = app.tools_dict()
                return self._json(obj)      # serialised and sent with the lock released
            if path == "/api/tools/library":
                with app._lock:
                    body = app.levels.library.answer("mm" if getattr(app.backend, "ini_is_metric", False) else "inch")
                return self._send(200, "application/json", body)
            if path == "/api/runs":
                q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
                with app._lock:
                    obj = app.runs_dict((q.get("program") or [""])[0])
                return self._json(obj)
            if path == "/api/shop":
                with app._lock:
                    obj = app.shop_dict()
                return self._json(obj)
            if path == "/api/history":
                q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
                return self._json(app.states.view(q.get("name", [""])[0], bool(q.get("pics")), bool(q.get("waits"))))
            if path == "/api/history/state":
                q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
                sid = q.get("id", [""])[0]
                return self._json(app.states.state(q.get("name", [""])[0], int(sid) if sid.isdigit() else 0, bool(q.get("look"))))
            if path == "/api/jobs":
                return self._json(app.jobs.day())
            if path == "/api/jobs/program":
                return self._json(app.jobs.program((urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("name") or [""])[0]))
            if path == "/api/papers":
                q = {k: v[0] for k, v in urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).items()}
                return self._json(app.papers.program(q["program"]) if "program" in q else app.papers.says(q.get("id", ""), q.get("today", "")))
            if path == "/api/blocks":
                return self._json(app.blocks.says())
            if path == "/api/photos":
                q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
                return self._json(app.photos.shown((q.get("program") or [""])[0], (q.get("id") or [""])[0]))
            if path == "/api/run/address":
                return self._json(phone_address.addresses(*app.listens))
            if path == "/api/alerts":
                return self._json(app.alerts.said(self.may_run()))
            if path == "/api/check":
                with app._lock:
                    obj = app.check.shown(urllib.parse.urlsplit(self.path).query == "mm=1")
                return self._json(obj)
            if path == "/api/mdi":
                with app._lock:
                    obj = app.mdi_dict()
                return self._json(obj)      # serialised and sent with the lock released
            if path == "/api/jog":
                with app._lock:
                    obj = app.jog_dict()
                return self._json(obj)      # serialised and sent with the lock released
            if path == "/api/setup":
                with app._lock:
                    obj = app.setup_dict()
                return self._json(obj)      # serialised and sent with the lock released
            if path == "/api/status":
                with app._lock:
                    obj = app.status_dict()
                return self._json(obj)      # serialised and sent with the lock released
            if path == "/api/ai":
                off = "" if self.may_run() else "Log in to use the assistant"
                return self._json(app.ai_now(off) if "live=1" in urllib.parse.urlsplit(self.path).query.split("&") else app.ai_dict(off))
            if page_files.has_version(path):
                got = files.of_version(path)
                if got:
                    return self._sent(got, page_files.FOR_GOOD)
                at = folders.served(page_files.without_version(path).lstrip("/"))           # (a picture beside a module: it has no version)
                return self._sent(files.plain(at), page_files.ASK) if at and at.suffix in page_files.PICTURES else self._send(404, "text/plain", b"this version of the page is gone")
            # the new page is the start page; the older one, with every page of the control, is current.html, as online
            at = folders.PAGES.get(path or "/", path.lstrip("/"))
            p = folders.served(at)
            if p is None:
                return self._send(404, "text/plain", b"not found")
            if p.suffix == ".html" and path not in ("", *folders.PAGES):
                short = next((k for k, v in folders.PAGES.items() if v == at and k.endswith(".html")), "/")         # (a page names the others by their short addresses)
                return self._send(302, "text/plain", b"", Location=short)
            return self._sent(files.plain(p) if p.suffix != ".html" else files.bare(at, p) if p.name == "login.html" else files.page(at, p), page_files.ASK)

        def _sent(self, f: page_files.Sent, keep: str) -> None:
            """a file of the page (page_files.py): packed, and not at all when the browser has it"""
            more = {"ETag": f.mark, "Vary": "Accept-Encoding"}
            if page_files.knows(self.headers, f.mark):
                return self._send(304, f.kind, b"", keep, **more)
            body, packed = f.bytes(page_files.accepts_gzip(self.headers))
            self._send(200, f.kind, body, keep, **more, **({"Content-Encoding": "gzip"} if packed else {}))

        def do_POST(self):  # noqa: N802
            if self._refused("POST"):
                return None
            path = self.path.split("?", 1)[0]
            if path not in ("/api/cmd", "/api/edit", "/api/catalog", "/api/workpiece", "/api/part", "/api/tools", "/api/mdi", "/api/jog", "/api/setup", "/api/status", "/api/ai", "/api/classic", "/api/runs", "/api/shop", "/api/jobs", "/api/history", "/api/papers", "/api/blocks", "/api/photos", "/api/alerts", "/api/check"):
                self.close_connection = True        # what was sent stays unread: nothing more on this connection
                return self._send(404, "text/plain", b"not found")
            try:
                req = json.loads((self.rfile.read(int(self.headers.get("Content-Length") or 0)) if self.given is None else self.given) or b"{}")
                late = late_order.why(self.headers.get("X-Seen"), path, req, time.monotonic(), feed=lambda: app.backend.poll().feed_override, rapid=lambda: app.backend.poll().rapid_override) if isinstance(req, dict) else ""
                if late:
                    res = {"ok": False, "message": late}
                elif path == "/api/edit":
                    res = app.edit(req)
                elif path == "/api/catalog":
                    res = app.catalog_action(req)
                elif path == "/api/tools":
                    res = app.tools_action(req)
                elif path == "/api/runs":
                    res = app.runs_action(req)
                elif path == "/api/shop":
                    res = app.shop_action(req)
                elif path == "/api/jobs":
                    res = app.jobs.action(req)
                elif path == "/api/history":
                    res = app.states.action(req)
                elif path == "/api/papers":
                    res = app.papers.action(req)
                elif path == "/api/blocks":
                    res = app.blocks.action(req)
                elif path == "/api/photos":
                    res = app.photos.action(req)
                elif path == "/api/alerts":
                    res = app.alerts.action(req)
                elif path == "/api/check":
                    res = app.check.action(req)
                elif path == "/api/mdi":
                    res = app.mdi_action(req)
                elif path == "/api/jog":
                    res = app.jog_action(req)
                elif path == "/api/setup":
                    res = app.setup_action(req)
                elif path == "/api/status":
                    res = app.status_action(req)
                elif path == "/api/ai":
                    # keys and money: only after the login, or, where no password is set, at this computer itself
                    res = app.ai_action(req) if str(req.get("action", "")).strip().lower() not in AI_KEYS or self.may_keep() else {
                        "ok": False, "message": "Set a password for this console first, or do it at the computer it runs on" + (": there a key goes in with python3 server/assistant/ai_keys.py" if str(req.get("action", "")).strip().lower() == "key" else "")}
                elif path == "/api/workpiece":
                    res = app.set_workpiece(req)
                elif path == "/api/part":
                    res = app.set_part(req)
                elif path == "/api/classic":
                    with app._lock:
                        res = classic.press(app, req.get("key"))
                        res["screen"] = classic.screen(app)
                else:
                    res = app.command(str(req.get("cmd", "")), req.get("value"))
            except Exception as exc:
                res = {"ok": False, "message": f"error: {exc}"}
            self._json(self.for_them(res))

    return Handler


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="ConvoMill web console: the service (needs Python 3.10 or newer)")
    ap.add_argument("--demo", action="store_true", help="mock machine, no LinuxCNC")
    ap.add_argument("--attach", action="store_true", help="attach to a running LinuxCNC (keep its program)")
    ap.add_argument("-ini", "--ini", default=None, help="LinuxCNC INI")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8090)
    login.add_options(ap)
    args = ap.parse_args(argv)
    done = login.commands(args, login.login_file())
    if done is not None:
        return done
    backend = make_backend(demo=args.demo, ini_path=Path(args.ini) if args.ini else None)
    ini_says = backend.program_dir
    if (programs := own_programs.outside(ini_says, args.demo)) != ini_says:
        backend._explicit_program_dir = programs
    if args.demo:
        demo_tbl = Path(os.environ.get("DP_WEB_DEMO_TOOLS") or settings.folder("web") / "demo-tool.tbl")
        if not demo_tbl.is_file() and backend.tool_table_path.is_file():
            demo_tbl.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(backend.tool_table_path, demo_tbl)
        backend._explicit_tool_table_path = demo_tbl
    why = "" if args.demo else unfit(backend.ini_path)
    if why:
        print(f"[convomill-web] not for this machine: {why}", file=sys.stderr, flush=True)
        backend.close()
        return 2
    # the demo opens with a catalog part; a real machine opens with no program (see WebConsole)
    app = WebConsole(backend, attach=args.attach, default_program=DEFAULT_PROGRAM if args.demo else None)
    runs = os.environ.get("DP_WEB_RUNS")
    if runs or (runs is None and not args.demo):
        app.runs = RunLog(Path(runs) if runs else backend.program_dir / RUNS_FILE, sim=args.demo or is_simulator(backend.ini_path))
        app.runs.dropped = lambda rows: app.facts.fold(rows, app.runs.sim)
        app.jobs = Jobs(app, app.runs.path.with_name(".jobs.json"))
    states = os.environ.get("DP_WEB_HISTORY")
    if states or (states is None and not args.demo):
        app.states.open(Path(states) if states else backend.program_dir / ".history")
    if args.demo:                       # (what is tried there takes no number of a real invoice)
        app.papers.path = lambda: TOOLS_OUT_FILE.with_name("papers") / "demo.json"
    app.alerts.keep(None if args.demo else TOOLS_OUT_FILE.with_name("alerts.json"), app.runs.path.with_name(f"{app.runs.path.stem}.called.json") if app.runs.path else None)
    app.start()
    app.listens = (args.host, args.port)
    who = login.Login(backend, login.login_file())
    end = time.monotonic() + 3          # (started by LinuxCNC as its screen, it can be there before LinuxCNC says which INI it runs: until then it counts as a real machine)
    while not args.demo and hasattr(backend, "stat") and not backend.stat.ini_filename and time.monotonic() < end:
        time.sleep(0.1)
        backend.poll()
    handler = make_handler(app, who)
    threading.Thread(target=handler.page.ready, name="dp-web-pack", daemon=True).start()
    srv = connections.Server((args.host, args.port), handler)
    for line in who.at_start(args.host):
        print(f"[convomill-web] {line}", flush=True)
    if args.attach:
        print(f"[convomill-web] LinuxCNC runs with {backend.ini_path}", flush=True)
        if missing_subs(backend.ini_path, "o<dp_hole> call [1]\n"):
            print("[convomill-web] its SUBROUTINE_PATH does not name ConvoMill's folder: is that your own configuration, and not the copy for ConvoMill?", flush=True)
    print(f"[convomill-web] ConvoMill {app_version.VERSION}: http://{args.host}:{args.port}/  backend={backend.poll().backend_name}", flush=True)
    try:
        srv.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        pass
    finally:
        app.stop()
        srv.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
