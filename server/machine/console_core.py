"""Authentic classic control front-panel state machine backed by LinuxCNC 2.9 (v3).

Matches the real classic control executive (001.I03.12):
  MODE SELECT menu keys:
    0 = JOG MODE              C = CATALOG MODE
    1 = AUTO MODE             D = DELETE PROGRAM
    2 = SINGLE EVENT          G = GRAPHICS
    3 = PROGRAM MODE          T = TERMINAL MODE
    4 = EDIT MODE             FAULT/STATUS = FAULTS DISPLAY
    5 = SET UP MODE           ISO ASSIST   = PREPARATORY FUNCTIONS
    6 = TOOL TABLES
    7 = LEARN / MDI MODE
    8 = TRANSMIT/RECEIVE
"""
from __future__ import annotations

import hashlib
import json
import bisect
import datetime
import math
import re
import sys
import threading
import time
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

import folders
from app_version import STAMP


import panel_keys  # noqa: E402
from dp_model import (  # noqa: E402
    build_dp_program,
    default_template_blocks,
    format_dp_block,
    validate_dp_program,
)
from lcnc_backend import BaseBackend, MachineState  # noqa: E402
from sim_timing import max_linear_ips, segment_speeds  # noqa: E402

KEYS: dict[str, tuple[int, int]] = dict(panel_keys.KEYS)
# Physical panel `/` (`INCR` shifted / slash button) maps to bit (5, 2), while keeping BIT_TO_KEY[(5, 2)] == "INCR".
KEYS["/"] = KEYS["INCR"]
JOG_AXES: dict[str, int] = dict(panel_keys.JOG)
OVERRIDE_CLAMP = dict(panel_keys.OVERRIDE_CLAMP)

BIT_TO_KEY: dict[tuple[int, int], str] = {}
for _k_name, _k_bit in KEYS.items():
    if _k_bit not in BIT_TO_KEY or _k_name == "INCR":
        BIT_TO_KEY[_k_bit] = _k_name


@dataclass(frozen=True)
class AuthField:
    letter: str
    desc: str
    default: str = ""


@dataclass(frozen=True)
class AuthEventSpec:
    event_id: str
    menu_label: str
    screen_title: str
    fields: tuple[AuthField, ...]


# Complete 16-event word tables verified directly against the real 001.I03.12 executive
AUTHENTIC_EVENTS: tuple[AuthEventSpec, ...] = (
    AuthEventSpec("0", "0-POSITION", "POSITION", (
        AuthField("P", "XY PLANE", ""),
        AuthField("X", "END POINT", "0.0"),
        AuthField("Y", "END POINT", "0.0"),
        AuthField("Z", "END POINT", "0.5"),
        AuthField("V", "VECTOR ANGLE", ""),
        AuthField("D", "VECTOR LENGTH", ""),
        AuthField("F", "FEED RATE", ""),
        AuthField("G", "G CYCLE", "0"),
        AuthField("C", "CUTTER COMP", ""),
        AuthField("W", "1ST Z-REF PLANE", ""),
        AuthField("O", "2ND Z-REF PLANE", ""),
        AuthField("K", "PECK DEPTH", ""),
        AuthField("Q", "PECK CLEARANCE", ""),
        AuthField("L", "DWELL TIME (SEC)", ""),
    )),
    AuthEventSpec("1", "1-LINEAR MILL", "LINEAR MILL", (
        AuthField("P", "XY PLANE", ""),
        AuthField("X", "END POINT", ""),
        AuthField("Y", "END POINT", ""),
        AuthField("Z", "END POINT", ""),
        AuthField("V", "VECTOR ANGLE", ""),
        AuthField("D", "VECTOR LENGTH", ""),
        AuthField("R", "RADIUS", ""),
        AuthField("F", "FEED RATE", "15.0"),
        AuthField("T", "TIME", ""),
        AuthField("G", "G CYCLE", ""),
        AuthField("C", "CUTTER COMP", ""),
    )),
    AuthEventSpec("2", "2-ARC MILL", "ARC MILL", (
        AuthField("P", "XY PLANE", ""),
        AuthField("X", "END POINT", ""),
        AuthField("Y", "END POINT", ""),
        AuthField("I", "CENTER X", "0.0"),
        AuthField("J", "CENTER Y", "0.0"),
        AuthField("Z", "END POINT HELIX", ""),
        AuthField("A", "START ANGLE", ""),
        AuthField("B", "END ANGLE", ""),
        AuthField("R", "RADIUS", ""),
        AuthField("E", "END RADIUS", ""),
        AuthField("D", "DIRECTION", "0"),
        AuthField("F", "FEED RATE", "15.0"),
        AuthField("G", "G CYCLE", ""),
        AuthField("C", "CUTTER COMP", ""),
    )),
    AuthEventSpec("3", "3-FRAME MILL", "FRAME MILL", (
        AuthField("X", "WIDTH", "2.0"),
        AuthField("Y", "HEIGHT", "1.5"),
        AuthField("Z", "DEPTH", "-0.1"),
        AuthField("W", "1ST Z-REF PLANE", "0.1"),
        AuthField("O", "2ND Z-REF PLANE", ""),
        AuthField("R", "RADIUS", "0.25"),
        AuthField("D", "DIRECTION", "0"),
        AuthField("C", "CUTTER COMP", "0"),
        AuthField("G", "G CYCLE", "0"),
        AuthField("K", "PECK DEPTH", "0.1"),
        AuthField("J", "ROUGH CUT", ""),
        AuthField("L", "FINISH CUT", ""),
        AuthField("P", "PLUNGE FEED RATE", "6.0"),
        AuthField("F", "FEED RATE", "12.0"),
        AuthField("V", "FINISH FEED RATE", ""),
    )),
    AuthEventSpec("4", "4-CIRCLE MILL", "CIRCLE MILL", (
        AuthField("X", "CENTER X", "1.0"),
        AuthField("Y", "CENTER Y", "1.0"),
        AuthField("Z", "DEPTH", "-0.1"),
        AuthField("W", "1ST Z-REF PLANE", "0.1"),
        AuthField("O", "2ND Z-REF PLANE", ""),
        AuthField("R", "RADIUS", "0.5"),
        AuthField("A", "OVERLAP ANGLE", ""),
        AuthField("D", "DIRECTION", "1"),
        AuthField("C", "CUTTER COMP", "1"),
        AuthField("G", "G CYCLE", "0"),
        AuthField("K", "PECK DEPTH", "0.1"),
        AuthField("J", "ROUGH CUT", ""),
        AuthField("L", "FINISH CUT", ""),
        AuthField("P", "PLUNGE FEED RATE", "6.0"),
        AuthField("F", "FEED RATE", "12.0"),
        AuthField("V", "FINISH FEED RATE", ""),
    )),
    AuthEventSpec("5", "5-BOLT CIRCLE", "BOLT CIRCLE", (
        AuthField("X", "CENTER X", "0.0"),
        AuthField("Y", "CENTER Y", "0.0"),
        AuthField("Z", "DEPTH", "-0.5"),
        AuthField("A", "START ANGLE", "0.0"),
        AuthField("R", "RADIUS", "1.5"),
        AuthField("F", "FEED RATE", "8.0"),
        AuthField("G", "G CYCLE", "1"),
        AuthField("W", "1ST Z-REF PLANE", "0.1"),
        AuthField("O", "2ND Z-REF PLANE", ""),
        AuthField("K", "PECK DEPTH", ""),
        AuthField("Q", "PECK CLEARANCE", ""),
        AuthField("L", "DWELL TIME (SEC)", ""),
        AuthField("H", "NUMBER OF HOLES", "6"),
    )),
    AuthEventSpec("6", "6-REPEAT", "REPEAT", (
        AuthField("F", "FIRST EVENT", "1"),
        AuthField("T", "TIMES", "2"),
        AuthField("X", "X STEP", "1.0"),
        AuthField("Y", "Y STEP", ""),
        AuthField("Z", "Z STEP", ""),
        AuthField("P", "PLANE", ""),
        AuthField("V", "ANGLE", ""),
        AuthField("D", "DISTANCE", ""),
        AuthField("C", "ROTARY STEP", ""),
    )),
    AuthEventSpec("7", "7-SUBROUTINE", "SUBROUTINE", (
        AuthField("F", "FIRST EVENT", "1"),
        AuthField("L", "LAST EVENT", "3"),
    )),
    AuthEventSpec("8", "8-DWELL", "DWELL", (
        AuthField("L", "DWELL TIME (SEC)", "1.0"),
    )),
    AuthEventSpec("9", "9-M FUNCTION", "M FUNCTIONS", (
        AuthField("M", "MISC FUNCTION", ""),
        AuthField("S", "SPINDLE SPEED", ""),
        AuthField("E", "FIXTURE OFFSET", ""),
        AuthField("T", "TOOL (ASSIGNS H & D)", ""),
        AuthField("H", "TOOL LENGTH (OPT)", ""),
        AuthField("D", "CUTTER DIAM (OPT)", ""),
    )),
    AuthEventSpec("C", "C-CAVITY MILL", "CAVITY MILL", (
        AuthField("G", "G CYCLE (8/9)", "8"),
        AuthField("T", "TYPE 0-RECT 1-HEMI 2-TOR", "1"),
        AuthField("X", "CENTER X", "0.0"),
        AuthField("Y", "CENTER Y", "0.0"),
        AuthField("Z", "TOP Z", "0.0"),
        AuthField("R", "RADIUS", "0.75"),
        AuthField("D", "TOROID RMIN", "0.25"),
        AuthField("I", "RECT WIDTH", ""),
        AuthField("J", "RECT HEIGHT", ""),
        AuthField("L", "DEPTH Z", "-0.25"),
        AuthField("K", "DZ STEP", "0.1"),
        AuthField("F", "FEED RATE", "12.0"),
        AuthField("W", "REF PLANE 1", "0.5"),
    )),
    AuthEventSpec("E", "E-EIA", "EIA", (
        AuthField("E", "EIA G-CODE", "G0 X0 Y0"),
    )),
    AuthEventSpec("G", "G-GRAPHICS", "GRAPHICS", (
        AuthField("X", "AXIS ORIGIN", "0.0"),
        AuthField("Y", "AXIS ORIGIN", "0.0"),
        AuthField("Z", "AXIS ORIGIN", "0.0"),
        AuthField("H", "HORIZONTAL SCALE", "6.0"),
        AuthField("V", "VERTICAL SCALE", ""),
        AuthField("P", "PLANE SELECT", "3"),
        AuthField("T", "TYPE OF PLOT", "1"),
        AuthField("C", "CLEAR SCREEN", ""),
    )),
    AuthEventSpec("R", "R-ROTATE", "ROTATE", (
        AuthField("P", "PLANE", "0"),
        AuthField("X", "CENTER X", "0.0"),
        AuthField("Y", "CENTER Y", "0.0"),
        AuthField("C", "ANGLE", "45.0"),
    )),
    AuthEventSpec("S", "S-SET UP", "SET UP", (
        AuthField("X", "X AND Y SCALE", ""),
        AuthField("Z", "Z SCALE", ""),
        AuthField("P", "INCH/METRIC", "0"),
        AuthField("A", "X PART OFFSET", "0.0"),
        AuthField("B", "Y PART OFFSET", "0.0"),
        AuthField("F", "X HI TRAVEL LIM", ""),
        AuthField("G", "X LOW TRAVEL LIM", ""),
        AuthField("T", "Y HI TRAVEL LIM", ""),
        AuthField("W", "Y LOW TRAVEL LIM", ""),
        AuthField("M", "Z HI TRAVEL LIM", ""),
        AuthField("L", "Z LOW TRAVEL LIM", ""),
        AuthField("I", "X SYMMETRY", "0"),
        AuthField("J", "Y SYMMETRY", "0"),
    )),
    AuthEventSpec("T", "T-TEXT", "TEXT", (
        AuthField("T", "TEXT MESSAGE", "COMMENT"),
    )),
    AuthEventSpec("X", "X-EXT CYCLE", "EXTENDED CYCLE", (
        AuthField("G", "CYCLE 1-19", "1"),
        AuthField("X", "ORIGIN X"),
        AuthField("Y", "ORIGIN Y"),
        AuthField("Z", "DEPTH Z"),
        AuthField("T", "TOP Z/TIP"),
        AuthField("L", "LEN/DIA/FLAT"),
        AuthField("H", "WID/BOT/ROWS"),
        AuthField("K", "DZ/PITCH/THK"),
        AuthField("P", "STEP/PECK"),
        AuthField("A", "ANGLE DEG"),
        AuthField("F", "FEED RATE"),
        AuthField("Q", "PLUNGE FEED"),
        AuthField("R", "REF PLANE 1", "0.1"),
        AuthField("W", "CLEARANCE W", "0.5"),
        AuthField("M", "MODE/TYPE/CYC"),
        AuthField("D", "DIR 0=CW 1=CCW", "0"),
        AuthField("I", "END X/DX/STK"),
        AuthField("J", "END Y/DY/STK"),
        AuthField("C", "CORNER RAD"),
        AuthField("S", "SIDES/PASS/ZIG"),
        AuthField("N", "COUNT/SPRING"),
        AuthField("U", "FIN/CHM/ENT"),
        AuthField("V", "OVER/BREAK"),
        AuthField("E", "DWELL SEC"),
        AuthField("B", "FINISH FEED"),
    )),
)

_EXT_CYCLE_VISIBLE_WORDS: dict[int, tuple[str, ...]] = {
    1: ("G", "X", "Y", "T", "Z", "L", "H", "K", "P", "A", "F", "Q", "W", "D"),
    2: ("G", "X", "Y", "T", "Z", "L", "H", "K", "P", "A", "F", "Q", "W", "D"),
    3: ("G", "X", "Y", "T", "Z", "L", "K", "P", "M", "F", "Q", "W", "D"),
    4: ("G", "X", "Y", "T", "Z", "L", "H", "K", "P", "M", "F", "Q", "W", "D"),
    5: ("G", "X", "Y", "L", "H", "Z", "R", "W", "A", "K", "P", "U", "F", "Q", "B", "D"),
    6: ("G", "X", "Y", "L", "H", "Z", "R", "W", "A", "K", "P", "F", "Q", "D"),
    7: ("G", "X", "Y", "L", "H", "Z", "R", "W", "A", "M", "K", "P", "U", "F", "Q", "B"),
    8: ("G", "X", "Y", "L", "S", "C", "Z", "R", "W", "A", "M", "K", "P", "U", "F", "B"),
    9: ("G", "X", "Y", "L", "H", "Z", "R", "W", "A", "K", "U", "F", "Q", "B", "D"),
    10: ("G", "X", "Y", "L", "H", "Z", "R", "W", "A", "K", "P", "V", "U", "F", "Q", "B"),
    11: ("G", "X", "Y", "L", "H", "C", "I", "J", "Z", "R", "W", "A", "K", "P", "U", "F"),
    12: ("G", "X", "Y", "L", "I", "Z", "R", "W", "K", "P", "U", "F", "Q", "B", "D"),
    13: ("G", "X", "Y", "L", "Z", "R", "W", "K", "U", "F", "Q", "B", "D"),
    14: ("G", "X", "Y", "L", "K", "Z", "R", "W", "M", "D", "S", "F", "Q"),
    15: ("G", "X", "Y", "I", "A", "N", "S", "Z", "R", "W", "M", "F", "E", "P", "U", "V"),
    16: ("G", "X", "Y", "I", "J", "N", "H", "A", "S", "Z", "R", "W", "M", "F", "P", "U"),
    17: ("G", "X", "Y", "L", "U", "A", "T", "Z", "R", "W", "M", "F", "Q", "D"),
    18: ("G", "X", "Y", "I", "J", "L", "Z", "T", "K", "R", "W", "U", "P", "F", "Q", "B"),
    19: ("G", "X", "Y", "L", "K", "T", "Z", "R", "W", "A", "M", "D", "S", "N", "F", "Q"),
}


def ext_cycle_fields(spec: AuthEventSpec | None, blk: Any) -> tuple[AuthField, ...]:
    """Return active field specs for display/touch (filters Event X by active G1..G19 cycle)."""
    if spec is None:
        return ()
    if spec.event_id != "X" or blk is None:
        return spec.fields[:16]
    raw_g = str((getattr(blk, "fields", None) or {}).get("G", "1")).rstrip("/").strip()
    try:
        gid = int(float(raw_g)) if raw_g else 1
    except ValueError:
        gid = 1
    wanted = _EXT_CYCLE_VISIBLE_WORDS.get(gid)
    if not wanted:
        return spec.fields[:16]
    by_letter = {f.letter: f for f in spec.fields}
    return tuple(by_letter[l] for l in wanted if l in by_letter)[:16]


AUTH_EVENT_BY_ID = {spec.event_id: spec for spec in AUTHENTIC_EVENTS}

_HOLE_CYCLES = frozenset({"1", "2", "3", "4", "5", "7", "8"})
_CYCLE_WORDS = ("Z", "W", "O", "K", "Q", "L")


def _clean_word_int(val: str) -> str:
    s = (val or "").rstrip("/").strip()
    if not s:
        return ""
    try:
        return str(int(round(float(s))))
    except ValueError:
        return s


def _is_zero_val(val: str) -> bool:
    s = (val or "").rstrip("/").strip()
    if not s:
        return True
    try:
        return abs(float(s)) < 1e-9
    except ValueError:
        return False


def effective_field_defaults(blocks: list["ProgBlock"], pidx: int) -> dict[str, str]:
    """Return active/modal defaults for unprogrammed words of blocks[pidx].

    Matches ConvoMill / translator runtime semantics so operators can see on the CRT
    what values are silently active when words are omitted on sparse blocks.
    Only unprogrammed (blank) words are returned; required/non-modal coordinates are omitted.
    """
    if not blocks or pidx < 0 or pidx >= len(blocks):
        return {}

    modal_f = ""
    modal_p = "0"
    modal_c = "0"
    modal_units = "inch"
    setup_vals = {"X": "1", "Z": "1", "P": "0", "A": "0", "B": "0", "I": "0", "J": "0"}
    cyc_g = ""
    cyc_words: dict[str, str] = {}

    for b in blocks[:pidx]:
        if getattr(b, "deleted", False):
            continue
        beid = (b.event_id or "").upper()
        bf = b.fields or {}
        if beid in ("0", "1", "2", "3", "4", "5", "C", "X") and bf.get("F", "").strip():
            modal_f = bf["F"].rstrip("/").strip()
        if beid in ("0", "1", "2"):
            if bf.get("P", "").strip():
                modal_p = _clean_word_int(bf["P"]) or modal_p
            if bf.get("C", "").strip():
                modal_c = _clean_word_int(bf["C"]) or modal_c
        if beid == "S":
            if bf.get("P", "").strip():
                modal_units = "mm" if _clean_word_int(bf["P"]) == "1" else "inch"
                setup_vals["P"] = _clean_word_int(bf["P"]) or setup_vals["P"]
            if not any((bf.get(k, "") or "").strip() for k in ("X", "Z", "P", "A", "B", "I", "J", "F", "G", "T", "W", "M", "L")):
                setup_vals.update({"X": "1", "Z": "1", "A": "0", "B": "0", "I": "0", "J": "0"})
            else:
                for k in ("X", "Z", "A", "B", "I", "J"):
                    if (bf.get(k, "") or "").strip():
                        setup_vals[k] = bf[k].rstrip("/").strip()

        if beid == "0":
            g_str = _clean_word_int(bf.get("G", ""))
            if g_str == "0":
                cyc_g = ""
                cyc_words = {}
            elif g_str in _HOLE_CYCLES:
                if g_str != cyc_g:
                    cyc_words = {}
                cyc_g = g_str
                for w in _CYCLE_WORDS:
                    if bf.get(w, "").strip():
                        cyc_words[w] = bf[w].strip()
            elif cyc_g:
                for w in _CYCLE_WORDS:
                    if bf.get(w, "").strip():
                        cyc_words[w] = bf[w].strip()
        elif beid in ("1", "2", "3", "4", "C"):
            cyc_g = ""
            cyc_words = {}

    blk = blocks[pidx]
    eid = (blk.event_id or "").upper()
    f = blk.fields or {}
    out: dict[str, str] = {}

    if eid in ("3", "4"):
        eff_g = _clean_word_int(f.get("G", "")) or "0"
        eff_c = _clean_word_int(f.get("C", "")) or "0"
        eff_f = f.get("F", "").rstrip("/").strip() or modal_f
        out.update({"G": "0", "C": "0", "K": "0", "L": "0"})
        if eid == "3":
            out["R"] = "0"
        else:
            out["A"] = "0"
        if eff_c in ("", "0"):
            out["D"] = "0"
        if f.get("W", "").strip():
            out["O"] = f["W"].rstrip("/").strip()
        if eff_g == "7":
            out["J"] = "0.254" if modal_units == "mm" else "0.010"
        if modal_f:
            out["F"] = modal_f
        out["P"] = eff_f if eff_f else "=F"
        fin_val = f.get("L", "").strip()
        if fin_val and not _is_zero_val(fin_val):
            out["V"] = eff_f if eff_f else "=F"
    elif eid == "0":
        out["P"] = modal_p
        out["C"] = modal_c
        out["G"] = cyc_g or "0"
        eff_g = _clean_word_int(f.get("G", "")) or cyc_g
        if eff_g in _HOLE_CYCLES:
            same_cyc = (not f.get("G", "").strip()) or (_clean_word_int(f["G"]) == cyc_g)
            if same_cyc:
                for w, val in cyc_words.items():
                    out[w] = val
            if modal_f:
                out["F"] = modal_f
            eff_w = f.get("W", "").rstrip("/").strip() or out.get("W", "").rstrip("/").strip()
            if eff_w and "O" not in out:
                out["O"] = eff_w
    elif eid == "1":
        out.update({"P": modal_p, "C": modal_c, "G": "0"})
        if modal_f:
            out["F"] = modal_f
    elif eid == "2":
        out.update({"P": modal_p, "C": modal_c, "D": "0", "G": "0"})
        if modal_f:
            out["F"] = modal_f
    elif eid == "5":
        out["A"] = "0"
        if cyc_g:
            out["G"] = cyc_g
            eff_g = _clean_word_int(f.get("G", "")) or cyc_g
            if eff_g == cyc_g:
                for w, val in cyc_words.items():
                    out[w] = val
            eff_w = f.get("W", "").rstrip("/").strip() or out.get("W", "").rstrip("/").strip()
            if eff_w and "O" not in out:
                out["O"] = eff_w
        if modal_f:
            out["F"] = modal_f
    elif eid == "C":
        out.update({"G": "8", "T": "0", "K": "0"})
        if modal_f:
            out["F"] = modal_f
    elif eid == "R":
        out.update({"P": "0", "X": "0", "Y": "0", "C": "0"})
    elif eid == "S":
        out.update(setup_vals)
    elif eid == "X":
        out.update({"G": "1", "D": "0", "R": "0.1", "W": "0.5"})
        if modal_f:
            out["F"] = modal_f

    return {k: v for k, v in out.items() if not (f.get(k, "") or "").strip() and v}

JOG_RATE_MAP = {
    "0": (0, "0-SLOW", 0.05),
    "1": (1, "1-MEDIUM", 0.20),
    "2": (2, "2-FAST", 0.60),
    "3": (3, "3-RAPID", 1.00),
}
JOG_RATE_MAP_MM = {
    "0": (0, "0-SLOW", 1.5),
    "1": (1, "1-MEDIUM", 5.0),
    "2": (2, "2-FAST", 15.0),
    "3": (3, "3-RAPID", 25.0),
}
JOG_STEP_MAP = {
    "4": (1, "4-0.0001 INCH", 0.0001),
    "5": (2, "5-0.0010 INCH", 0.0010),
    "6": (3, "6-0.0100 INCH", 0.0100),
    "7": (4, "7-0.1000 INCH", 0.1000),
    "8": (5, "8-1.0000 INCH", 1.0000),
}
JOG_STEP_MAP_MM = {
    "4": (1, "4-0.0010 MM", 0.0010),
    "5": (2, "5-0.0100 MM", 0.0100),
    "6": (3, "6-0.1000 MM", 0.1000),
    "7": (4, "7-1.0000 MM", 1.0000),
    "8": (5, "8-10.000 MM", 10.000),
}

_DP_PARSE_RE = re.compile(
    r"^\s*(?P<del>/)?\s*(?:N\s*(?P<seq>\d+(?:\.\d*)?|\.\d+)\s*)?\(\s*(?P<eid>[0-9A-Za-z])\s*(?P<evslash>/)?\s*\)(?P<body>[^$#]*)(?:[$#].*)?\s*$"
)
_DP_WORD_RE = re.compile(r"([A-Za-z])([^A-Za-z$#]+)")
_BARE_EIA_RE = re.compile(
    r"^\s*(?P<del>/)?\s*(?:N\s*(?P<seq>\d+(?:\.\d*)?|\.\d+)\s*)?(?P<body>[GMXYZIJKRFTQSHDLEABCUVWP][^$#]*?)(?:[$#].*)?\s*$",
    re.I,
)
_FANUC_O_RE = re.compile(r"^\s*O\d+(?:\b|\s|\(|$)", re.I)


@dataclass
class ProgBlock:
    event_id: str
    fields: dict[str, str]
    raw_override: str | None = None
    seq: str | None = None
    deleted: bool = False
    event_slash: bool = False
    extra_words: list[tuple[str, str]] = field(default_factory=list)

    def format(self, seq: int) -> str:
        """The block as a line. The service asks for the whole program with every state of the machine, to see whether it is another one: what
        was worked out before stands as long as nothing in the block has changed."""
        if self.raw_override is not None:
            return self.raw_override
        of = (seq, self.seq, self.event_id, self.deleted, self.event_slash, tuple(self.fields.items()), tuple(map(tuple, self.extra_words)))
        said = self.__dict__.get("_said")
        if said is None or said[0] != of:
            said = self._said = (of, self._format(seq))
        return said[1]

    def _format(self, seq: int) -> str:
        prefix = "/" if self.deleted else ""
        seq_str = self.seq if self.seq is not None else str(seq)
        eid = self.event_id.upper()
        ev_tag = f"({eid}/)" if self.event_slash else f"({eid})"
        if eid in ("T", "E"):
            val = (self.fields.get(eid) or "").replace("$", "").replace("\r", "").replace("\n", "").strip()
            return f"{prefix}N{seq_str}{ev_tag}{val}$"
        extra_by_letter: dict[str, list[str]] = {}
        for ek, ev in self.extra_words:
            ev_s = (ev or "").replace("$", "").replace("\r", "").replace("\n", "").strip().upper()
            if ev_s:
                extra_by_letter.setdefault(ek.upper(), []).append(ev_s)
        spec = AUTH_EVENT_BY_ID.get(eid)
        if spec is None:
            parts_u: list[str] = []
            for k, v in self.fields.items():
                kl = k.upper()
                vs = (v or "").replace("$", "").replace("\r", "").replace("\n", "").strip().upper()
                if vs:
                    parts_u.append(f"{kl}{vs}")
                    for ev_s in extra_by_letter.pop(kl, ()):
                        parts_u.append(f"{kl}{ev_s}")
            for kl, vals in extra_by_letter.items():
                for ev_s in vals:
                    parts_u.append(f"{kl}{ev_s}")
            return f"{prefix}N{seq_str}{ev_tag}{''.join(parts_u)}$"
        parts: list[str] = []
        seen: set[str] = set()
        for f in spec.fields:
            seen.add(f.letter)
            v = (self.fields.get(f.letter) or "").replace("$", "").replace("\r", "").replace("\n", "").strip().upper()
            if v:
                parts.append(f"{f.letter}{v}")
            for ev_s in extra_by_letter.pop(f.letter, ()):
                parts.append(f"{f.letter}{ev_s}")
        for k, raw in self.fields.items():
            kl = k.upper()
            v = (raw or "").replace("$", "").replace("\r", "").replace("\n", "").strip().upper()
            if kl not in seen:
                if v:
                    parts.append(f"{kl}{v}")
                for ev_s in extra_by_letter.pop(kl, ()):
                    parts.append(f"{kl}{ev_s}")
        for kl, vals in extra_by_letter.items():
            for ev_s in vals:
                parts.append(f"{kl}{ev_s}")
        return f"{prefix}N{seq_str}{ev_tag}{''.join(parts)}$"


def _parse_single_dp_line(line: str, fallback_event: str = "1") -> ProgBlock | None:
    s = line.strip()
    if not s or s.upper() in ("E", "E$", "E#", "END", "END$", "END#", "%"):
        return None
    if _FANUC_O_RE.match(s):
        return None
    m = _DP_PARSE_RE.match(s)
    if not m:
        em = _BARE_EIA_RE.match(s)
        if em:
            raw_seq = em.group("seq")
            if raw_seq is not None and raw_seq.endswith("."):
                raw_seq = raw_seq[:-1]
            body = em.group("body").strip()
            return ProgBlock(
                event_id="E",
                fields={"E": body},
                raw_override=s,
                seq=raw_seq,
                deleted=bool(em.group("del")),
            )
        return None
    deleted = bool(m.group("del"))
    seq = m.group("seq")
    if seq is not None and seq.endswith("."):
        seq = seq[:-1]
    eid = m.group("eid").upper()
    ev_slash = bool(m.group("evslash"))
    body = m.group("body").strip()
    fmap: dict[str, str] = {}
    extra_words: list[tuple[str, str]] = []
    if eid in ("T", "E"):
        fmap[eid] = body
    else:
        for wm in _DP_WORD_RE.finditer(body):
            wl = wm.group(1).upper()
            wv = wm.group(2).strip()
            if wl in fmap:
                extra_words.append((wl, wv))
            else:
                fmap[wl] = wv
    return ProgBlock(
        event_id=eid,
        fields=fmap,
        seq=seq,
        deleted=deleted,
        event_slash=ev_slash,
        extra_words=extra_words,
    )


_DP_HINT_RE = re.compile(
    r"^\s*(?:/\s*)?(?:N\s*(?:\d+(?:\.\d*)?|\.\d+)\s*)?\(\s*[0-9CESPRTGMX]\s*/?\s*\)",
    re.IGNORECASE,
)


def _is_dp_program_header(s: str) -> bool:
    return (
        s.startswith("(")
        and s.endswith((")", ")$", ")#"))
        and not (_DP_PARSE_RE.match(s) and ("$" in s or "#" in s))
    )


def _looks_like_dp_text(text: str) -> bool:
    saw_header = False
    for raw in text.splitlines():
        s = raw.strip()
        if not s:
            continue
        if s == "%":
            if not saw_header:
                continue
            return False
        if _DP_HINT_RE.match(s):
            return True
        if _is_dp_program_header(s):
            saw_header = True
            continue
        if _FANUC_O_RE.match(s):
            continue
        if s.upper().startswith(("G", "M", "O", ";")):
            return False
    return False


def _default_starter_blocks() -> list[str]:
    """Return a starter ConvoMill program using standard 1, 2, 3... block numbers."""
    return [
        "N1(T)CONVOMILL DEMO PART$",
        "N2(9)E1T3S2500M3$",
        "N3(9)M8$",
        "N4(0)X0.Y0.Z0.5$",
        "N5(3)X2.Y1.5R0.25Z-0.1W0.1C0D0K0.1F12.P6.$",
        "N6(0)X1.Y0.75Z0.5$",
        "N7(4)X1.Y0.75R0.35Z-0.15W0.1C1D1K0.15F12.P6.$",
        "N8(0)Z1.$",
        "N9(9)M5M9$",
        "N10(9)M30$",
    ]


def _seq_num_for_block(blk: "ProgBlock", idx: int) -> float:
    if blk.seq is not None:
        try:
            return float(blk.seq)
        except (TypeError, ValueError):
            pass
    return float(idx + 1)


def format_block_seq(blk: "ProgBlock", idx: int) -> str:
    """Return the block's display sequence string (e.g. '1', '2', '2.5')."""
    if blk.seq is not None:
        s = str(blk.seq).strip()
        if s:
            return s
    return str(idx + 1)


def next_inserted_seq(blocks: list["ProgBlock"], insert_after_idx: int) -> str:
    """Compute the N-number when inserting after `insert_after_idx` (1-step or decimal midpoint)."""
    if not blocks or insert_after_idx < 0:
        return "1"
    idx = min(insert_after_idx, len(blocks) - 1)
    prev_n = _seq_num_for_block(blocks[idx], idx)
    if idx + 1 >= len(blocks):
        return str(int(math.floor(prev_n)) + 1)
    next_n = _seq_num_for_block(blocks[idx + 1], idx + 1)
    if next_n - prev_n > 1.0 + 1e-6:
        return str(int(math.floor(prev_n)) + 1)
    if next_n > prev_n + 1e-6:
        mid = f"{0.5 * (prev_n + next_n):.3f}".rstrip("0").rstrip(".")
        if mid:
            return mid
    return str(idx + 2)


def dp_canon(text: str) -> list[tuple]:
    """The blocks of a ConvoMill text without what makes no difference: blank lines, header casing, spacing, a trailing '$'."""
    out: list[tuple] = []
    for ln in (text or "").splitlines():
        blk = _parse_single_dp_line(ln.strip()) if ln.strip() else None
        if blk is not None:
            fields = {k: str(v).strip().upper() for k, v in (blk.fields or {}).items()}
            more = [(str(k).upper(), str(v).strip().upper()) for k, v in (blk.extra_words or [])]          # a second M code
            out.append((str(blk.seq or "").lstrip("0") or "0", str(blk.event_id or "").upper(), fields, more, bool(blk.deleted), bool(blk.event_slash)))
    return out


@lru_cache(maxsize=4)            # (several places ask for the mark of the program that is open)
def program_mark(text: str, is_dp: bool = True) -> str:
    """What a made program is known by ("made_text" in its .cad.json): it is another one once somebody changed it."""
    if is_dp:
        what = [[n, e, sorted(f.items()), *rest] for n, e, f, *rest in dp_canon(text)]
    else:
        # (which version wrote it is no other program)
        what = [ln.strip() for ln in text.splitlines() if ln.strip() and not ("(CONVOMILL " in ln and STAMP.match(ln))]
    return hashlib.sha256(json.dumps(what).encode("utf-8")).hexdigest()


def _parse_dp_blocks(text: str) -> tuple[str, list[ProgBlock]]:
    name = "P0000001"
    saw_header = False
    blocks: list[ProgBlock] = []
    for raw in text.splitlines():
        s = raw.strip()
        if not s:
            continue
        if s == "%":
            if not blocks:
                continue
            break
        if _is_dp_program_header(s):
            inner = s[1:-2 if s.endswith((")$", ")#")) else -1].strip()
            if inner and not blocks and not saw_header:
                name = re.sub(r"[^A-Z0-9_-]", "", inner.upper())[:8] or "P0000001"
                saw_header = True
            continue
        if s.upper() in ("END", "END$", "END#", "E", "E$", "E#"):
            break
        blk = _parse_single_dp_line(s)
        if blk is not None:
            blocks.append(blk)
    if not blocks:
        return _parse_dp_blocks(build_dp_program(name, _default_starter_blocks()))
    return name, blocks


def dp_line_to_block_index(dp_lines: list[str], dp_line: int) -> int:
    """Map a 1-based .dp source line number to a 0-based _parse_dp_blocks index."""
    if dp_line < 1 or not dp_lines:
        return 0
    saw_header = False
    blk_idx = -1
    for lineno, raw in enumerate(dp_lines, start=1):
        s = raw.strip()
        if not s or s == "%":
            if lineno >= dp_line:
                break
            continue
        if not saw_header and blk_idx < 0 and _is_dp_program_header(s):
            saw_header = True
            if lineno >= dp_line:
                return 0
            continue
        if s.upper() in ("END", "END$", "END#", "E", "E$", "E#"):
            if lineno >= dp_line:
                break
            break
        if _FANUC_O_RE.match(s):
            if lineno >= dp_line:
                return max(0, blk_idx)
            continue
        saw_header = True
        if _parse_single_dp_line(s) is not None:
            blk_idx += 1
        if lineno >= dp_line:
            return max(0, blk_idx)
    return max(0, blk_idx)


def block_index_to_dp_line(dp_lines: list[str], block_idx: int) -> int:
    """Map a 0-based _parse_dp_blocks index back to a 1-based .dp source line number."""
    if block_idx < 0 or not dp_lines:
        return 0
    saw_header = False
    cur_idx = -1
    for lineno, raw in enumerate(dp_lines, start=1):
        s = raw.strip()
        if not s or s == "%":
            continue
        if not saw_header and cur_idx < 0 and _is_dp_program_header(s):
            saw_header = True
            continue
        if s.upper() in ("END", "END$", "END#", "E", "E$", "E#"):
            break
        if _FANUC_O_RE.match(s):
            continue
        saw_header = True
        if _parse_single_dp_line(s) is not None:
            cur_idx += 1
            if cur_idx == block_idx:
                return lineno
    return 0


class ConsoleCore:
    """Thread-safe authentic classic control state machine & panel controller (v3)."""

    def __init__(self, backend: BaseBackend, can_status_fn=None):
        self.backend = backend
        self.can_status_fn = can_status_fn
        self.on_change = None
        self._lock = threading.RLock()

        # Mode navigation
        self.mode: str = "START"
        self.prev_mode: str = "AUTO"
        self.iso_assist: bool = False
        self.iso_page: int = 1

        # Display preferences
        self.pos_display: str = "MACH+PZS+FIX+TL"
        self.coord_view: str = "WORK"
        self.auto_subview: str = "NORMAL"

        # Status & logging
        self.notice: str = ""
        self.program_status: str = ""
        self.plc_log: list[str] = ["LINUXCNC-40M: READY (PUSH MODE SELECT)"]
        self.last_key: str = ""
        self._estop_button_held: bool = False

        # JOG MODE state
        self.jog_rate_key: str = "1"
        self.jog_step_key: str = ""
        self.jog_selected_item: str = "1"
        self.jog_zero_set: bool = False
        self.ref_mode: bool = False
        self.handwheel_axis: int | None = None
        self.jog_origin: tuple[float, float, float] = (0.0, 0.0, 0.0)
        self.jog_held: dict[str, bool] = {ax: False for ax in JOG_AXES}
        self._jog_active_continuous: set[int] = set()

        # AUTO / CATALOG / DELETE / GRAPHICS / LEARN
        self.part_id: str = "P0000001"
        self.auto_scroll: int | None = None
        self.mdi_buf: str = ""
        self.mdi_history: list[str] = []
        self.cat_cursor: int = 0
        self.cat_num_buf: str = ""
        self.gfx_view: str = "XY"
        self.gfx_zoom: float = 1.0
        self.gfx_buf: str = ""
        self.gfx_sim_active: bool = False
        self.gfx_sim_paused: bool = False
        self.gfx_sim_done: bool = False
        self.gfx_sim_single: bool = False
        self.gfx_sim_seg_idx: int = 0
        self.gfx_sim_total: int = 0
        self.gfx_sim_seg_t: float = 0.0
        self.gfx_sim_pos: tuple[float, float, float] | None = None
        self.gfx_sim_line: int = 0
        self.gfx_sim_elapsed_s: float = 0.0
        self._gfx_sim_last_t: float = 0.0
        self.gfx_sim_run_id: int = 0
        self.dry_run_speed_pct: float = 100
        self._dry_speed_custom: bool = False
        self._loaded_units: str = "inch"
        self._loaded_extra_offsets: dict[int, tuple[float, float, float]] | None = None
        self.single_block: bool = False
        self.meta_version: int = 0
        self._last_touch_act: tuple[str, int, float] | None = None
        self.delete_mode: str = "EVENTS"
        self.delete_confirm: bool = False
        self.delete_first_n: str = ""
        self.delete_last_n: str = ""
        self.delete_field: str = "F"

        # Authentic 6-TOOL TABLES (MENU -> H / D / E)
        self.tool_subview: str = "MENU"  # MENU, H, D, E
        self.tool_cursor: int = 0
        self.tool_scroll_top: int = 0
        self.tool_num_buf: str = ""
        self.wcs_cursor: int = 0

        # Authentic 5-SET UP toggles
        self.setup_buf: str = ""
        self.setup_pi: str = "PI0"
        self.setup_tm: str = "TM0"
        self.setup_mx: str = "MX0"
        self.setup_my: str = "MY0"
        self.setup_aa: str = "AA0"

        # FAULT/STATUS subviews
        self.fault_subview: str = "FAULTS"

        # T/R & TERMINAL
        self.tr_source: str = "S1"
        self.tr_target: str = "T4"
        self.tr_buf: str = ""
        self.term_baud: str = "B6"
        self.term_buf: str = ""

        # 3-PROGRAM & 4-EDIT conversational editor state
        self.prog_name, self.prog_blocks = _parse_dp_blocks(
            build_dp_program("P0000001", _default_starter_blocks())
        )
        self.prog_idx: int = 0
        self.prog_scroll_pos: float = 0.0
        self._prog_scroll_from: float = 0.0
        self._prog_scroll_target: float = 0.0
        self._prog_scroll_start_t: float = 0.0
        self._prog_scroll_dur: float = 0.24
        self._prog_scroll_animating: bool = False
        self.prog_letter: str = ""
        self.prog_val: str = ""
        self.event_picker: bool = True

        # 4-EDIT character buffer for current block
        self.edit_line_buf: str = ""
        self.edit_backup: str = ""
        self.edit_char_idx: int = 0

        self._voice_undo_stack: list[tuple] = []        # (name, blocks, cursor, (units, offsets))
        # what else goes back with a step: {its place in the stack: [(file, its bytes before)]}
        self._undo_files: dict[int, list[tuple[Path, bytes]]] = {}

        self.screen_version: int = 1
        self._dirty_notify: bool = False

    # ------------------------------------------------------------------
    # Internal helpers
    # ------------------------------------------------------------------
    def _log(self, msg: str) -> None:
        stamp = datetime.datetime.now().strftime("%H:%M:%S")
        self.plc_log.append(f"{stamp} {msg}")
        if len(self.plc_log) > 12:
            self.plc_log = self.plc_log[-12:]
        self.notice = msg

    def _bump(self) -> None:
        self.screen_version += 1
        self._dirty_notify = True

    def notify_change(self) -> None:
        """Invoke on_change outside _lock if any state update occurred."""
        with self._lock:
            dirty = self._dirty_notify
            self._dirty_notify = False
        cb = getattr(self, "on_change", None) if dirty else None
        if callable(cb):
            try:
                cb()
            except Exception:
                pass

    def set_handwheel_axis(self, axis_idx: int | None) -> None:
        with self._lock:
            self.handwheel_axis = axis_idx
            self._bump()
        self.notify_change()

    def set_coord_view(self, view: str) -> None:
        v = view.upper()
        if v not in ("WORK", "MACH"):
            return
        with self._lock:
            self.coord_view = v
            self.pos_display = "MACH+PZS+FIX+TL" if v == "WORK" else "MACH"
            self._bump()
        self.notify_change()

    def set_notice(self, msg: str) -> None:
        with self._lock:
            self.notice = msg
            self._bump()
        self.notify_change()

    def clear_estop_hold(self) -> None:
        with self._lock:
            self._estop_button_held = False

    def _prog_scroll_target_for(self, pidx: int | None = None) -> float:
        if not self.prog_blocks:
            return 0.0
        idx = self.prog_idx if pidx is None else pidx
        idx = max(0, min(idx, len(self.prog_blocks) - 1))
        return float(max(0, idx - 5))

    def step_prog_scroll_locked(self, now: float | None = None) -> tuple[float, bool]:
        """Advance smooth PROGRAM BLOCKS scroll position under self._lock."""
        target = self._prog_scroll_target_for()
        if not self._prog_scroll_animating:
            if abs(self._prog_scroll_target - target) > 1e-6:
                self.prog_scroll_pos = self._prog_scroll_from = self._prog_scroll_target = target
            return self.prog_scroll_pos, False
        if abs(self._prog_scroll_target - target) > 1e-6:
            self.prog_scroll_pos = self._prog_scroll_from = self._prog_scroll_target = target
            self._prog_scroll_animating = False
            return target, False
        t_now = time.monotonic() if now is None else float(now)
        u = (t_now - self._prog_scroll_start_t) / max(1e-4, self._prog_scroll_dur)
        if u >= 1.0:
            self.prog_scroll_pos = self._prog_scroll_target
            self._prog_scroll_animating = False
            return self.prog_scroll_pos, False
        u = max(0.0, u)
        ease = 1.0 - (1.0 - u) ** 3
        self.prog_scroll_pos = self._prog_scroll_from + (self._prog_scroll_target - self._prog_scroll_from) * ease
        return self.prog_scroll_pos, True

    def step_prog_scroll(self, now: float | None = None) -> tuple[float, bool]:
        with self._lock:
            return self.step_prog_scroll_locked(now=now)

    def is_prog_scroll_animating(self) -> bool:
        with self._lock:
            return bool(self.mode == "PROGRAM" and self._prog_scroll_animating)

    def _sync_prog_scroll(self, animate: bool = False, now: float | None = None) -> None:
        t_now = time.monotonic() if now is None else float(now)
        if self._prog_scroll_animating:
            u = (t_now - self._prog_scroll_start_t) / max(1e-4, self._prog_scroll_dur)
            if u >= 1.0:
                cur = self._prog_scroll_target
            else:
                u = max(0.0, u)
                cur = self._prog_scroll_from + (self._prog_scroll_target - self._prog_scroll_from) * (1.0 - (1.0 - u) ** 3)
        else:
            cur = self.prog_scroll_pos
        target = self._prog_scroll_target_for()
        if (not animate) or self.mode != "PROGRAM" or abs(target - cur) < 1e-3:
            self.prog_scroll_pos = self._prog_scroll_from = self._prog_scroll_target = target
            self._prog_scroll_animating = False
            return
        dur = max(0.18, min(0.36, 0.14 + 0.04 * abs(target - cur)))
        self._prog_scroll_from = cur
        self._prog_scroll_target = target
        self._prog_scroll_start_t = t_now
        self._prog_scroll_dur = dur
        self.prog_scroll_pos = cur
        self._prog_scroll_animating = True

    def _sync_edit_buf(self) -> None:
        if not self.prog_blocks:
            self.edit_line_buf = ""
            self.edit_backup = ""
            self.edit_char_idx = 0
            return
        self.prog_idx = max(0, min(self.prog_idx, len(self.prog_blocks) - 1))
        blk = self.prog_blocks[self.prog_idx]
        s = blk.format(self.prog_idx + 1)
        self.edit_line_buf = s
        self.edit_backup = s
        self.edit_char_idx = min(max(0, s.find(")") + 1), len(s))

    def flush_pending_edits(self) -> None:
        """Commit any pending CRT PROGRAM field or EDIT buffer before external sync."""
        with self._lock:
            if self.mode == "EDIT":
                self._commit_edit_line()
            elif self.mode == "PROGRAM" and self.prog_letter:
                self._commit_prog_field()

    def _set_mode(self, new_mode: str) -> None:
        if self.mode == "PROGRAM" and new_mode != "PROGRAM":
            self._commit_prog_field()
        elif self.mode == "EDIT" and new_mode != "EDIT":
            self._commit_edit_line()
        if (self.gfx_sim_active or self.gfx_sim_done) and new_mode not in ("GRAPHICS", "FAULT") and self.setup_tm != "TM3":
            self.reset_dry_run()
        if new_mode == "SINGLE":
            self.single_block = True
        elif new_mode == "AUTO":
            self.single_block = False
        if new_mode != self.mode and self.mode not in ("FAULT", "MENU"):
            self.prev_mode = self.mode
        self.mode = new_mode
        self.iso_assist = False
        self.delete_confirm = False
        self.gfx_buf = ""
        self.ref_mode = False
        self.jog_zero_set = False
        self.cat_num_buf = ""
        self.tr_buf = ""
        self.term_buf = ""
        if new_mode == "DELETE":
            self.delete_mode = "EVENTS"
            self.delete_first_n = ""
            self.delete_last_n = ""
            self.delete_field = "F"
        if new_mode == "JOG":
            st = self.backend.poll()
            pos = st.pos_work if self.coord_view == "WORK" else st.pos_mach
            self.jog_origin = pos
        elif new_mode == "PROGRAM":
            self.event_picker = True
            self.prog_letter = ""
            self.prog_val = ""
            self._sync_prog_scroll(animate=False)
        elif new_mode == "EDIT":
            self._sync_edit_buf()
        elif new_mode == "TOOLS":
            self.tool_subview = "MENU"
            self.tool_num_buf = ""
        self._bump()

    def state(self) -> MachineState:
        return self.backend.poll()

    def is_dry_run_mode(self, state: MachineState | None = None) -> bool:
        """True when CYCLE START should simulate on CRT without moving axes."""
        with self._lock:
            if self.setup_tm == "TM3":
                return True
            if self.mode == "GRAPHICS":
                st = state if state is not None else self.backend.poll()
                return st.interp_state == "IDLE" and not st.paused and not st.tool_change
            return False

    def set_test_mode(self, code: str) -> bool:
        """Select a Set Up TEST MODE (TM0-TM5) as if keyed on the SET UP page.

        TM3 (ALL INHIBIT) is the ConvoMill dry run: CYCLE START simulates in any mode and nothing
        moves. Leaving TM3 cancels a running simulation.
        """
        code = (code or "").strip().upper()
        if code not in ("TM0", "TM1", "TM2", "TM3", "TM4", "TM5"):
            return False
        with self._lock:
            prev_tm = self.setup_tm
            if prev_tm == code:
                return True
            self.setup_tm = code
            if prev_tm == "TM3" and code != "TM3":
                self.reset_dry_run()
            self._log(f"TEST MODE {code}")
            self._bump()
        self.notify_change()
        return True

    def reset_dry_run(self) -> None:
        with self._lock:
            self.gfx_sim_active = False
            self.gfx_sim_paused = False
            self.gfx_sim_done = False
            self.gfx_sim_single = False
            self.gfx_sim_seg_idx = 0
            self.gfx_sim_total = 0
            self.gfx_sim_seg_t = 0.0
            self.gfx_sim_pos = None
            self.gfx_sim_line = 0
            self.gfx_sim_elapsed_s = 0.0
            self._gfx_sim_last_t = 0.0
            self.gfx_sim_run_id += 1

    def set_dry_run_speed_pct(self, pct: float) -> float:
        """Set software-only Dry-Run playback speed override (0–10000%, tenths and finer below
        100%, never sent to CNC)."""
        with self._lock:
            val = round(max(0.0, min(10000.0, float(pct))), 3)
            if val == int(val):
                val = int(val)
            self.dry_run_speed_pct = val
            self._dry_speed_custom = True
            self._bump()
            return val

    def start_dry_run(self, single_block: bool = False, *, notify: bool = True) -> bool:
        started = False
        with self._lock:
            segs = self.backend.program_info().get("segments") or []
            if not segs:
                self._log("DRY RUN: NO TOOLPATH LOADED")
                self._bump()
            elif self.gfx_sim_active and self.gfx_sim_paused:
                self.gfx_sim_paused = False
                self.gfx_sim_single = bool(single_block)
                self._gfx_sim_last_t = time.monotonic()
                self._log("DRY RUN RESUMED")
                self._bump()
                started = True
            else:
                self.gfx_sim_active = True
                self.gfx_sim_paused = False
                self.gfx_sim_done = False
                self.gfx_sim_single = bool(single_block)
                self.gfx_sim_seg_idx = 0
                self.gfx_sim_total = len(segs)
                self.gfx_sim_seg_t = 0.0
                self.gfx_sim_pos = (segs[0].x0, segs[0].y0, segs[0].z0)
                self.gfx_sim_line = segs[0].line
                self.gfx_sim_elapsed_s = 0.0
                self._gfx_sim_last_t = time.monotonic()
                self.gfx_sim_run_id += 1
                self._log("DRY RUN STARTED (NO MACHINE MOTION)")
                self._bump()
                started = True
        if notify:
            self.notify_change()
        return started

    def _dry_cache(self):
        """(segments, is_dp, source map, speeds, start time of each move at 100 %), cached per program."""
        pver = self.backend.program_version()
        cached = getattr(self, "_dry_segs_cache", None)
        if cached is None or cached[0] != pver:
            pinfo = self.backend.program_info()
            segs = pinfo.get("segments") or []
            is_dp = bool(pinfo.get("is_dp"))
            smap = dict(pinfo.get("source_map") or {}) if is_dp else {}
            # real speeds: programmed F per line (canned cycles included), rapids at the
            # machine's max velocity, so 100 % takes as long as the real cut
            speeds = segment_speeds(segs, str(pinfo.get("gcode") or ""),
                                    max_linear_ips(getattr(self.backend, "ini_path", None)))
            cum = [0.0]
            for i, seg in enumerate(segs):
                length = math.sqrt((seg.x1 - seg.x0) ** 2 + (seg.y1 - seg.y0) ** 2 + (seg.z1 - seg.z0) ** 2)
                sp = speeds[i] if i < len(speeds) else 1.0
                cum.append(cum[-1] + (length / sp if length > 1e-6 and sp > 0 else 0.0))
            cached = (pver, segs, is_dp, smap, speeds, cum)
            self._dry_segs_cache = cached
        return cached[1:]

    def dry_run_timeline(self) -> tuple[float, float]:
        """(where the simulation is, the whole program) in seconds at 100 %."""
        try:
            segs, _is_dp, _smap, _speeds, cum = self._dry_cache()
        except Exception:
            return 0.0, 0.0
        total = cum[-1] if cum else 0.0
        if not segs:
            return 0.0, 0.0
        if self.gfx_sim_done:
            return total, total
        if not self.gfx_sim_active:
            return 0.0, total
        i = max(0, min(len(segs), int(self.gfx_sim_seg_idx)))
        if i >= len(segs):
            return total, total
        return cum[i] + (cum[i + 1] - cum[i]) * max(0.0, min(1.0, float(self.gfx_sim_seg_t))), total

    def seek_dry_run(self, frac: float) -> bool:
        """Put the simulation at frac (0..1) of the program's time, held there (CYCLE START goes on)."""
        with self._lock:
            segs, _is_dp, _smap, _speeds, cum = self._dry_cache()
            if not segs:
                return False
            total = cum[-1]
            want = max(0.0, min(1.0, float(frac))) * total
            i = bisect.bisect_right(cum, want) - 1
            i = max(0, min(len(segs) - 1, i))
            dur = cum[i + 1] - cum[i]
            t = (want - cum[i]) / dur if dur > 0 else 0.0
            seg = segs[i]
            t = max(0.0, min(1.0, t))
            self.gfx_sim_active = True
            self.gfx_sim_paused = True
            self.gfx_sim_done = False
            self.gfx_sim_single = False
            self.gfx_sim_total = len(segs)
            self.gfx_sim_seg_idx = i
            self.gfx_sim_seg_t = t
            self.gfx_sim_pos = (seg.x0 + (seg.x1 - seg.x0) * t, seg.y0 + (seg.y1 - seg.y0) * t, seg.z0 + (seg.z1 - seg.z0) * t)
            self.gfx_sim_line = seg.line
            self.gfx_sim_run_id += 1          # the display starts its cut again from here
            self._bump()
        self.notify_change()
        return True

    def step_dry_run(self, dt_override: float | None = None, state: MachineState | None = None) -> bool:
        if not self.gfx_sim_active or self.gfx_sim_paused:
            return False
        if not self._lock.acquire(blocking=False):
            return False
        changed = False
        try:
            if not self.gfx_sim_active or self.gfx_sim_paused:
                return False
            segs, is_dp, smap, speeds, _cum = self._dry_cache()
            self.gfx_sim_total = len(segs)
            if not segs or self.gfx_sim_seg_idx >= len(segs):
                self.gfx_sim_active = False
                self.gfx_sim_done = True
                if segs:
                    last = segs[-1]
                    self.gfx_sim_pos = (last.x1, last.y1, last.z1)
                    self.gfx_sim_line = last.line
                self._log("DRY RUN COMPLETE")
                self._bump()
                changed = True
                return True

            now = time.monotonic()
            if dt_override is not None:
                dt = max(0.0, float(dt_override))
            else:
                dt = max(0.0, min(0.25, now - (self._gfx_sim_last_t or now)))
            self._gfx_sim_last_t = now
            if dt <= 1e-6:
                return False

            st = state if state is not None else self.backend.poll()
            if self.setup_tm != "TM3" and (st.interp_state != "IDLE" or st.paused or st.tool_change):
                self.reset_dry_run()
                self._bump()
                changed = True
                return False
            ovr_pct = (
                float(self.dry_run_speed_pct)
                if self._dry_speed_custom
                else (100.0 if st.feed_override is None else float(st.feed_override))
            )
            ovr = max(0.0, ovr_pct / 100.0)
            rem_time = dt * ovr
            start_line = self.gfx_sim_line
            if rem_time <= 1e-7:
                return False
            self.gfx_sim_elapsed_s += dt

            while rem_time > 1e-7 and self.gfx_sim_seg_idx < len(segs):
                seg = segs[self.gfx_sim_seg_idx]
                if self.gfx_sim_single and start_line and seg.line != start_line:
                    self.gfx_sim_pos = (seg.x0, seg.y0, seg.z0)
                    self.gfx_sim_line = seg.line
                    self.gfx_sim_seg_t = 0.0
                    self.gfx_sim_paused = True
                    disp_step = int(smap.get(seg.line, 0)) if (is_dp and smap) else seg.line
                    self._log(f"DRY RUN STEP N{disp_step:04d}" if disp_step > 0 else "DRY RUN STEP N----")
                    self._bump()
                    changed = True
                    return True

                length = math.sqrt(
                    (seg.x1 - seg.x0) ** 2 + (seg.y1 - seg.y0) ** 2 + (seg.z1 - seg.z0) ** 2
                )
                speed = speeds[self.gfx_sim_seg_idx] if self.gfx_sim_seg_idx < len(speeds) else 1.0
                if length <= 1e-6:
                    self.gfx_sim_seg_idx += 1
                    self.gfx_sim_seg_t = 0.0
                    self.gfx_sim_pos = (seg.x1, seg.y1, seg.z1)
                    self.gfx_sim_line = seg.line
                    continue
                seg_dur = length / speed
                rem_seg_time = (1.0 - self.gfx_sim_seg_t) * seg_dur
                if rem_time >= rem_seg_time - 1e-7:
                    rem_time -= rem_seg_time
                    self.gfx_sim_seg_idx += 1
                    self.gfx_sim_seg_t = 0.0
                    self.gfx_sim_pos = (seg.x1, seg.y1, seg.z1)
                    self.gfx_sim_line = seg.line
                else:
                    t = self.gfx_sim_seg_t + rem_time / seg_dur
                    self.gfx_sim_seg_t = min(1.0, t)
                    self.gfx_sim_pos = (
                        seg.x0 + (seg.x1 - seg.x0) * self.gfx_sim_seg_t,
                        seg.y0 + (seg.y1 - seg.y0) * self.gfx_sim_seg_t,
                        seg.z0 + (seg.z1 - seg.z0) * self.gfx_sim_seg_t,
                    )
                    self.gfx_sim_line = seg.line
                    rem_time = 0.0

            if self.gfx_sim_seg_idx >= len(segs):
                last = segs[-1]
                self.gfx_sim_pos = (last.x1, last.y1, last.z1)
                self.gfx_sim_seg_idx = len(segs)
                self.gfx_sim_seg_t = 1.0
                self.gfx_sim_active = False
                self.gfx_sim_paused = False
                self.gfx_sim_done = True
                self.gfx_sim_line = last.line
                self._log("DRY RUN COMPLETE")
            self._bump()
            changed = True
            return True
        finally:
            self._lock.release()
            if changed:
                self.notify_change()

    def _program_edit_inhibited(self) -> bool:
        if self.setup_pi == "PI1":
            self._log("PROGRAM INPUT INHIBITED (PI1 — SET PI0 IN 5-SET UP)")
            return True
        return False

    def _open_catalog_file_for_edit(self, p: Path, txt: str | None = None) -> bool:
        if txt is None:
            try:
                txt = p.read_text(encoding="utf-8", errors="replace")
            except OSError as exc:
                self._log(f"READ ERR: {exc}")
                return False
        if p.suffix.lower() != ".dp" and not _looks_like_dp_text(txt):
            self._log("EDIT SUPPORTS .DP FILES ONLY")
            return False
        u, eo = self.backend._resolve_file_translate_args(p)
        self._loaded_units, self._loaded_extra_offsets = u, (dict(eo) if eo else None)
        self._sync_loaded_dp_program(txt, p.name)
        self._log(f"EDIT {p.name} (S2=LOAD TO CNC)")
        self._set_mode("PROGRAM")
        self.event_picker = False
        return True

    def _sync_loaded_dp_program(self, text: str, name: str) -> None:
        self.reset_dry_run()
        self.auto_scroll = None
        if not text:
            self.meta_version += 1
            return
        pname = Path(name or "P0000001").stem.upper()[:8] or "P0000001"
        self.part_id = pname
        if name.lower().endswith(".dp") or _looks_like_dp_text(text):
            parsed_name, blocks = _parse_dp_blocks(text)
            if blocks:
                new_pname = pname if pname != "COM1" else parsed_name
                old_sig = [(b.event_id, b.fields, b.seq, b.deleted, b.raw_override, b.event_slash, tuple(b.extra_words)) for b in self.prog_blocks]
                new_sig = [(b.event_id, b.fields, b.seq, b.deleted, b.raw_override, b.event_slash, tuple(b.extra_words)) for b in blocks]
                same_prog = (new_pname == self.prog_name and new_sig == old_sig)
                self.prog_name = new_pname
                self.prog_blocks = blocks
                if not same_prog:
                    self.prog_idx = 0
                    self.prog_letter = ""
                    self.prog_val = ""
                    self.event_picker = True
                else:
                    self.prog_idx = max(0, min(self.prog_idx, len(blocks) - 1))
                self._sync_edit_buf()
                self._sync_prog_scroll(animate=False)
        self.meta_version += 1

    def _jog_rate_label(self, key: str) -> str:
        rmap = JOG_RATE_MAP_MM if bool(getattr(self.backend, "ini_is_metric", False)) else JOG_RATE_MAP
        return rmap.get(str(key), (1, str(key), 0.0))[1]

    def _jog_step_label(self, key: str) -> str:
        smap = JOG_STEP_MAP_MM if bool(getattr(self.backend, "ini_is_metric", False)) else JOG_STEP_MAP
        return smap.get(str(key), (0, str(key), 0.0))[1]

    def set_single_block(self, enabled: bool) -> None:
        with self._lock:
            want = bool(enabled)
            self.single_block = want
            if self.mode in ("AUTO", "SINGLE"):
                self.mode = "SINGLE" if want else "AUTO"
            self._bump()
        self.notify_change()

    def set_loaded_units(self, units: str) -> None:
        with self._lock:
            self._loaded_units = "mm" if str(units).lower() == "mm" else "inch"
            self.meta_version += 1
            self._bump()
        self.notify_change()

    def set_mpg_step(self, step_key: str) -> None:
        with self._lock:
            self.jog_step_key = str(step_key)
            label = self._jog_step_label(str(step_key))
            self._log(f"HANDWHEEL STEP {label}")
            self._bump()
        self.notify_change()

    def append_mdi_log(self, cmd: str, msg: str) -> None:
        with self._lock:
            self.mdi_history.append(cmd)
            if len(self.mdi_history) > 50:
                self.mdi_history = self.mdi_history[-50:]
            self._log(msg)
            self._bump()
        self.notify_change()

    def sync_from_backend_program(self) -> None:
        with self._lock:
            info = self.backend.program_info()
            txt = info.get("source_text") or ""
            title = info.get("title") or ""
            init_u = self.backend.program_initial_units_hint()
            if init_u in ("mm", "inch"):
                self._loaded_units = init_u
            else:
                self._loaded_units = "inch"
            eo = info.get("extra_offsets")
            self._loaded_extra_offsets = dict(eo) if eo else None
            if txt and title:
                self._sync_loaded_dp_program(txt, title)
                self._bump()
        self.notify_change()

    def jog_step_inches(self) -> float:
        smap = JOG_STEP_MAP_MM if bool(getattr(self.backend, "ini_is_metric", False)) else JOG_STEP_MAP
        if self.jog_step_key in smap:
            return smap[self.jog_step_key][2]
        return 0.0

    def jog_vel_ips(self) -> float:
        rmap = JOG_RATE_MAP_MM if bool(getattr(self.backend, "ini_is_metric", False)) else JOG_RATE_MAP
        default = (1, "1-MEDIUM", 5.0 if rmap is JOG_RATE_MAP_MM else 0.20)
        return rmap.get(self.jog_rate_key, default)[2]

    def _machine_needs_enable(self, state=None) -> bool:
        st = state if state is not None else self.backend.poll()
        return st.estop or not st.machine_on

    def softkey_labels(self) -> list[str]:
        """7 bottom softkey labels matching real classic control CRT screens."""
        with self._lock:
            return self._softkey_labels_locked()

    def _softkey_labels_locked(self) -> list[str]:
        if self.iso_assist:
            return ["", "", "", "", "", "", "EXIT\nDISPLAY"]

        if self.mode == "START":
            last = "MACHINE\nON" if self._machine_needs_enable() else "CATALOG"
            return ["ADVANCED\nFEATURES", "CUSTOMER\nSERVICE", "", "", "", "MODE\nMENU", last]

        if self.mode == "MENU":
            return ["0 JOG", "1 AUTO", "2 SINGLE", "3 PROG", "5 SET UP", "C CAT", "MACHINE\nON" if self._machine_needs_enable() else "6 TOOLS"]

        if self.mode == "JOG":
            hw = "HW:OFF" if self.handwheel_axis is None else f"HW:{'XYZ'[self.handwheel_axis]}"
            s7 = "MACHINE\nON" if self._machine_needs_enable() else "ZERO\nZ"
            return [f"SELECT\n{hw}", "HOME\nALL", "ZERO\nX", "PART ZERO\nSHIFT", "FIXTURE\nOFFSETS", "TOOL\nLENGTH", s7]

        if self.mode in ("AUTO", "SINGLE"):
            st = self.state()
            if st.tool_change:
                s1 = "CONFIRM\nTOOL"
            else:
                s1 = "MACHINE\nON" if self._machine_needs_enable() else "CYCLE\nSTART"
            s6 = "AUTO\nMODE" if self.mode == "SINGLE" else "SINGLE\nEVENT MODE"
            return [s1, "GRAPHICS\nDISPLAY", "POSITION\nDISPLAY", "COORDINATE\nSELECTION", "ABORT\nEVENT", s6, "CATALOG"]

        if self.mode == "PROGRAM":
            return ["FRONT END\nGRAPHICS", "LOAD TO\nCNC", "DELETE\nEVENT", "COPY/\nSTORE", "INSERT\nEVENT", "RUN CALC\nASSIST", "EDIT\nMODE"]

        if self.mode == "EDIT":
            return ["NEXT\nLINE", "NEXT\nCHARACTER", "/", "DELETE\nCHARACTER", "DELETE\nEVENT", "CANCEL\nLAST ENTRY", "LOAD TO\nCNC"]

        if self.mode == "SETUP":
            s7 = "MACHINE\nON" if self._machine_needs_enable() else "TOOL\nTABLES"
            return ["ZERO\nX", "ZERO\nY", "SET\nDATE", "SET\nTIME", "NEXT\nWCS", "HOME\nALL", s7]

        if self.mode == "TOOLS":
            if self.tool_subview == "E":
                return ["SELECT\nWCS", "ZERO\nX", "ZERO\nY", "ZERO\nZ", "H TOOL\nLENGTH", "D CUTTER\nDIAMETER", "EXIT\nDISPLAY"]
            return ["LOAD\nTOOL", "H TOOL\nLENGTH", "D CUTTER\nDIAMETER", "E FIXTURE\nOFFSETS", "G43\nON", "G49\nOFF", "EXIT\nDISPLAY"]

        if self.mode == "LEARN":
            return ["RUN\nMDI", "CLEAR\nLINE", "TEACH\nPOS", "LOAD TO\nCNC", "HOME\nALL", f"VIEW\n{self.coord_view}", "MACHINE\nON" if self._machine_needs_enable() else "AUTO"]

        if self.mode == "CATALOG":
            return ["SCROLL\nKEYS", "LOAD\nPART", "EDIT\nPART", "NEW\nPART", "DELETE\nPROGRAM", "GRAPHICS", "MACHINE\nON" if self._machine_needs_enable() else "AUTO"]

        if self.mode == "DELETE":
            if self.delete_mode == "FILE":
                if self.delete_confirm:
                    return ["CONFIRM\nDELETE", "CANCEL", "", "", "", "", "EXIT\nDISPLAY"]
                return ["DELETE\nPROGRAM", "DELETE\nEVENTS", "", "", "", "", "CATALOG"]
            return ["START\nDELETE", "DELETE\nFILE", "", "", "", "", "CATALOG"]

        if self.mode == "TR":
            return ["START\nOPERATION", "ABORT\nOPERATION", "1 AUTO", "C CATALOG", "", "", "EXIT\nDISPLAY"]

        if self.mode == "GRAPHICS":
            return ["XY\nVIEW", "XZ\nVIEW", "YZ\nVIEW", "ISO\nVIEW", "ZOOM\n+", "ZOOM\n-", "EXIT\nDISPLAY"]

        if self.mode == "TERMINAL":
            return ["REFRESH", "3 PROG", "1 AUTO", "", "", "", "EXIT\nDISPLAY"]

        if self.mode == "FAULT":
            if self.fault_subview == "STATUS":
                st = self.state()
                return [
                    "FAULTS\nDISPLAY",
                    "I/O\nTABLES",
                    "",
                    "SYSTEM\nSETTINGS",
                    f"OPTIONAL\nSTOP {'ON' if st.optional_stop else 'OFF'}",
                    f"BLOCK\nDEL {'ON' if st.block_delete else 'OFF'}",
                    "EXIT\nDISPLAY",
                ]
            return ["STATUS\nDISPLAY", "I/O\nTABLES", "CLEAR\nFAULTS", "SYSTEM\nSETTINGS", "MACHINE\nON", "ESTOP\nRESET", "EXIT\nDISPLAY"]

        return ["MODE\nSELECT", "", "", "", "", "", "EXIT\nDISPLAY"]

    # ------------------------------------------------------------------
    # Physical panel inputs
    # ------------------------------------------------------------------
    def press_bit(self, byte: int, bit: int) -> str | None:
        name = BIT_TO_KEY.get((int(byte), int(bit)))
        if name:
            self.press_key(name)
        return name

    def press_key(self, name: str) -> None:
        key = str(name).upper().strip()
        if key == "SPACE":
            key = "INCR"
        try:
            with self._lock:
                self._press_key_locked(key)
        finally:
            self.notify_change()

    def _press_key_locked(self, key: str) -> None:
        self.last_key = key

        if key == "CYCLE START":
            self.cycle_start()
            return

        if key == "MODE SELECT":
            self._set_mode("MENU")
            self._log("MODE SELECT")
            return

        if key == "FAULT/STATUS":
            if self.mode == "FAULT":
                self._set_mode(self.prev_mode)
            else:
                self.fault_subview = "FAULTS"
                self._set_mode("FAULT")
            return

        if key == "ISO ASSIST":
            if self.iso_assist:
                self.iso_assist = False
            else:
                self.iso_page = 1
                self.iso_assist = True
            self._bump()
            return

        if key == "RESET":
            self.reset_dry_run()
            self.backend.reset()
            self.iso_assist = False
            self.jog_zero_set = False
            self.ref_mode = False
            self.delete_confirm = False
            self.setup_buf = ""
            self.mdi_buf = ""
            self.prog_val = ""
            self.prog_letter = ""
            st = self.backend.poll()
            if self._estop_button_held:
                self._log("RELEASE E-STOP FIRST")
            elif st.estop or not st.machine_on:
                ok = self.backend.machine_on(True)
                self._log("RESET / SERVOS ON" if ok else "RESET FAILED (CHECK E-STOP)")
            else:
                self._log("RESET")
            self._bump()
            return

        if self.iso_assist:
            if key == "SOFT 7":
                self.iso_assist = False
            elif key in ("SOFT LEFT", "SOFT RIGHT"):
                self.iso_page = 2 if self.iso_page == 1 else 1
            self._bump()
            return

        if key.startswith("SOFT "):
            self._handle_softkey(key)
            self._bump()
            return

        handler = {
            "START": self._key_menu,
            "MENU": self._key_menu,
            "JOG": self._key_jog,
            "AUTO": self._key_auto,
            "SINGLE": self._key_auto,
            "PROGRAM": self._key_program,
            "EDIT": self._key_edit,
            "SETUP": self._key_setup,
            "TOOLS": self._key_tools,
            "LEARN": self._key_learn,
            "TR": self._key_tr,
            "CATALOG": self._key_catalog,
            "DELETE": self._key_delete,
            "GRAPHICS": self._key_graphics,
            "TERMINAL": self._key_terminal,
            "FAULT": self._key_fault,
        }.get(self.mode)
        if handler:
            handler(key)
        self._bump()

    def _enable_machine(self) -> None:
        if self._estop_button_held:
            self._log("RELEASE E-STOP FIRST")
            return
        ok = self.backend.machine_on(True)
        self._log("MACHINE ON" if ok else "MACHINE ON FAILED")

    def _block_load_if_running(self) -> bool:
        st_chk = self.backend.poll()
        if st_chk.interp_state != "IDLE":
            self._log(f"CANNOT LOAD WHILE {st_chk.interp_state} — STOP MOTION FIRST")
            self._bump()
            return True
        return False

    def _load_editor_to_cnc(self) -> None:
        if self._block_load_if_running():
            return
        try:
            self._commit_prog_field()
            dp_txt = self._current_dp_text()
            ok, msg = self.backend.load_program_text(
                dp_txt,
                name=f"{self.prog_name}.DP",
                units=self._loaded_units,
                extra_offsets=self._loaded_extra_offsets,
            )
        except Exception as exc:
            ok, msg = False, f"LOAD ERR: {exc}"
        self.program_status = msg
        self.part_id = self.prog_name
        self._log(msg)
        if ok:
            self._set_mode("AUTO")

    def _handle_softkey(self, key: str) -> None:
        if self.mode == "START":
            if key == "SOFT 1":
                self.fault_subview = "SYSTEM"
                self._set_mode("FAULT")
            elif key == "SOFT 2":
                self.fault_subview = "STATUS"
                self._set_mode("FAULT")
            elif key == "SOFT 6":
                self._set_mode("MENU")
            elif key == "SOFT 7":
                if self._machine_needs_enable():
                    self._enable_machine()
                else:
                    self._set_mode("CATALOG")
            return

        if self.mode == "MENU":
            mapping = {
                "SOFT 1": "JOG",
                "SOFT 2": "AUTO",
                "SOFT 3": "SINGLE",
                "SOFT 4": "PROGRAM",
                "SOFT 5": "SETUP",
                "SOFT 6": "CATALOG",
            }
            if key in mapping:
                self._set_mode(mapping[key])
            elif key == "SOFT 7":
                if self._machine_needs_enable():
                    self._enable_machine()
                else:
                    self._set_mode("TOOLS")
            return

        if self.mode == "JOG":
            if key == "SOFT 1":
                self.handwheel_axis = 0 if self.handwheel_axis is None else (
                    self.handwheel_axis + 1 if self.handwheel_axis < 2 else None
                )
                self._log("HANDWHEEL OFF" if self.handwheel_axis is None else f"{'XYZ'[self.handwheel_axis]} HANDWHEEL")
            elif key == "SOFT 2":
                self.backend.home_all()
                self._log("HOME ALL")
            elif key == "SOFT 3":
                _, msg = self.backend.zero_axis(0)
                self._log(msg)
            elif key == "SOFT 4":
                self.jog_zero_set = not self.jog_zero_set
                self.jog_selected_item = "9" if self.jog_zero_set else self.jog_rate_key
                self._log("PART ZERO SHIFT: PRESS X, Y, Z, OR ENTER (XY)" if self.jog_zero_set else "PART ZERO SHIFT OFF")
            elif key == "SOFT 5":
                self._set_mode("TOOLS")
                self.tool_subview = "E"
                self._log("FIXTURE OFFSETS (E)")
            elif key == "SOFT 6":
                self._set_mode("TOOLS")
                self.tool_subview = "H"
                self._log("TOOL LENGTHS (H)")
            elif key == "SOFT 7":
                if self._machine_needs_enable():
                    self._enable_machine()
                else:
                    _, msg = self.backend.zero_axis(2)
                    self._log(msg)
            return

        if self.mode in ("AUTO", "SINGLE"):
            if key == "SOFT 1":
                if self._machine_needs_enable():
                    self._enable_machine()
                else:
                    self.cycle_start()
            elif key == "SOFT 2":
                self._set_mode("GRAPHICS")
            elif key == "SOFT 3":
                self.auto_subview = "POSITION" if self.auto_subview == "NORMAL" else "NORMAL"
            elif key == "SOFT 4":
                self.coord_view = "MACH" if self.coord_view == "WORK" else "WORK"
                self.pos_display = "MACH+PZS+FIX+TL" if self.coord_view == "WORK" else "MACH"
            elif key == "SOFT 5":
                self.reset_dry_run()
                if self.setup_tm != "TM3":
                    self.backend.rewind()
                self.auto_scroll = None
                self._log("EVENT ABORTED / REWOUND")
            elif key == "SOFT 6":
                self._set_mode("AUTO" if self.mode == "SINGLE" else "SINGLE")
            elif key == "SOFT 7":
                self._set_mode("CATALOG")
            elif key in ("SOFT LEFT", "SOFT RIGHT"):
                info = self.backend.program_info()
                max_scr = max(0, len(info.get("lines") or []) - 14)
                anchor_line = self.state().exec_line
                if self.setup_tm == "TM3" and (self.gfx_sim_active or self.gfx_sim_done) and self.gfx_sim_line > 0:
                    if info.get("is_dp"):
                        anchor_line = int((info.get("source_map") or {}).get(self.gfx_sim_line, 0))
                    else:
                        anchor_line = self.gfx_sim_line
                cur = self.auto_scroll if self.auto_scroll is not None else max(0, anchor_line - 4)
                delta_s = -5 if key == "SOFT LEFT" else 5
                self.auto_scroll = max(0, min(max_scr, cur + delta_s))
            return

        if self.mode == "PROGRAM":
            if key == "SOFT 1":
                self._commit_prog_field()
                dp_txt = self._current_dp_text()
                ok = True
                if dp_txt != (self.backend.program_info().get("source_text") or ""):
                    if self._block_load_if_running():
                        return
                    ok, msg = self.backend.load_program_text(
                        dp_txt,
                        name=f"{self.prog_name}.DP",
                        units=self._loaded_units,
                        extra_offsets=self._loaded_extra_offsets,
                    )
                    if not ok:
                        self._log(msg)
                if ok:
                    self._set_mode("GRAPHICS")
            elif key == "SOFT 2":
                self._load_editor_to_cnc()
            elif key == "SOFT 3":
                if self._program_edit_inhibited():
                    return
                if len(self.prog_blocks) > 1:
                    self.prog_blocks.pop(self.prog_idx)
                    self.prog_idx = min(self.prog_idx, len(self.prog_blocks) - 1)
                    self.prog_letter = ""
                    self.prog_val = ""
                    self._sync_prog_scroll(animate=False)
                    self._log("EVENT DELETED")
            elif key == "SOFT 4":
                if self._program_edit_inhibited():
                    return
                self._commit_prog_field()
                dp_txt = self._current_dp_text()
                target = self.backend.program_dir / f"{self.prog_name}.DP"
                try:
                    target.write_text(dp_txt, encoding="utf-8")
                    args_p = target.with_suffix(".args")
                    args_parts: list[str] = []
                    if self._loaded_units == "mm":
                        args_parts.append("--units mm")
                    if self._loaded_extra_offsets:
                        for k_off in sorted(self._loaded_extra_offsets):
                            ox, oy, oz = self._loaded_extra_offsets[k_off]
                            args_parts.append(f"--offset E{k_off}={ox},{oy},{oz}")
                    if args_parts:
                        args_p.write_text(" ".join(args_parts) + "\n", encoding="utf-8")
                    else:
                        args_p.unlink(missing_ok=True)
                    self._log(f"STORED {target.name}")
                except OSError as exc:
                    self._log(f"STORE ERR: {exc}")
            elif key == "SOFT 5":
                if self._program_edit_inhibited():
                    return
                self._commit_prog_field()
                spec = AUTH_EVENT_BY_ID["0"]
                seq_s = next_inserted_seq(self.prog_blocks, self.prog_idx)
                self.prog_blocks.insert(
                    self.prog_idx + 1,
                    ProgBlock("0", {f.letter: f.default for f in spec.fields}, seq=seq_s),
                )
                self.prog_idx += 1
                self.event_picker = True
                self.prog_letter = ""
                self.prog_val = ""
                self._sync_prog_scroll(animate=True)
            elif key == "SOFT 6":
                self.iso_assist = True
                self.iso_page = 1
            elif key == "SOFT 7":
                self._commit_prog_field()
                self._set_mode("EDIT")
            elif key == "SOFT LEFT":
                self._commit_prog_field()
                self.prog_idx = max(0, self.prog_idx - 1)
                self.event_picker = False
                self._sync_prog_scroll(animate=True)
            elif key == "SOFT RIGHT":
                self._commit_prog_field()
                self.prog_idx = min(len(self.prog_blocks) - 1, self.prog_idx + 1)
                self.event_picker = False
                self._sync_prog_scroll(animate=True)
            return

        if self.mode == "EDIT":
            if key == "SOFT 1":
                # NEXT LINE
                self._commit_edit_line()
                self.prog_idx = (self.prog_idx + 1) % len(self.prog_blocks)
                self._sync_edit_buf()
            elif key == "SOFT 2":
                # NEXT CHARACTER
                if self.edit_line_buf:
                    self.edit_char_idx = (self.edit_char_idx + 1) % len(self.edit_line_buf)
            elif key == "SOFT 3":
                if self._program_edit_inhibited():
                    return
                # Insert '/'
                self._edit_insert("/")
            elif key == "SOFT 4":
                if self._program_edit_inhibited():
                    return
                # DELETE CHARACTER
                if self.edit_line_buf and 0 <= self.edit_char_idx < len(self.edit_line_buf):
                    self.edit_line_buf = (
                        self.edit_line_buf[:self.edit_char_idx]
                        + self.edit_line_buf[self.edit_char_idx + 1:]
                    )
                    self.edit_char_idx = min(self.edit_char_idx, max(0, len(self.edit_line_buf) - 1))
            elif key == "SOFT 5":
                if self._program_edit_inhibited():
                    return
                # DELETE EVENT
                if len(self.prog_blocks) > 1:
                    self.prog_blocks.pop(self.prog_idx)
                    self.prog_idx = min(self.prog_idx, len(self.prog_blocks) - 1)
                    self._sync_edit_buf()
                    self._log("EVENT DELETED")
            elif key == "SOFT 6":
                # CANCEL LAST ENTRY
                self.edit_line_buf = self.edit_backup
                self.edit_char_idx = min(self.edit_char_idx, max(0, len(self.edit_line_buf) - 1))
                self._log("CANCELLED EDIT")
            elif key == "SOFT 7":
                self._commit_edit_line()
                self._load_editor_to_cnc()
            elif key == "SOFT LEFT":
                self.edit_char_idx = max(0, self.edit_char_idx - 1)
            elif key == "SOFT RIGHT":
                self.edit_char_idx = min(len(self.edit_line_buf), self.edit_char_idx + 1)
            return

        if self.mode == "SETUP":
            if key in ("SOFT 1", "SOFT 2"):
                _, msg = self.backend.zero_axis(0 if key == "SOFT 1" else 1)
                self._log(msg)
            elif key == "SOFT 3":
                self._log(datetime.datetime.now().strftime("DATE: %m/%d/%y"))
            elif key == "SOFT 4":
                self._log(datetime.datetime.now().strftime("TIME: %H:%M"))
            elif key == "SOFT 5":
                st = self.backend.poll()
                nxt = (st.g5x_index % 6) + 1
                _, msg = self.backend.select_wcs(nxt)
                self._log(msg)
            elif key == "SOFT 6":
                self.backend.home_all()
                self._log("HOME ALL")
            elif key == "SOFT 7":
                if self._machine_needs_enable():
                    self._enable_machine()
                else:
                    self._set_mode("TOOLS")
            return

        if self.mode == "TOOLS":
            tools = self.backend.read_tool_table()
            if self.tool_subview == "E":
                if key == "SOFT 1":
                    _, msg = self.backend.select_wcs(self.wcs_cursor + 1)
                    self._log(msg)
                elif key in ("SOFT 2", "SOFT 3", "SOFT 4"):
                    idx = {"SOFT 2": 0, "SOFT 3": 1, "SOFT 4": 2}[key]
                    axis_ch = ("X", "Y", "Z")[idx]
                    _, msg = self.backend.run_mdi(f"G10 L20 P{self.wcs_cursor + 1} {axis_ch}0")
                    self._log(msg)
                elif key == "SOFT 5":
                    self.tool_subview = "H"
                elif key == "SOFT 6":
                    self.tool_subview = "D"
                elif key == "SOFT 7":
                    self.tool_subview = "MENU"
                elif key == "SOFT LEFT":
                    self.wcs_cursor = max(0, self.wcs_cursor - 1)
                elif key == "SOFT RIGHT":
                    self.wcs_cursor = min(8, self.wcs_cursor + 1)
                return

            if key == "SOFT LEFT":
                if tools:
                    self.tool_cursor = max(0, min(len(tools) - 1, self.tool_cursor) - 1)
                else:
                    self.tool_cursor = 0
            elif key == "SOFT RIGHT" and tools:
                self.tool_cursor = min(len(tools) - 1, self.tool_cursor + 1)
            elif key == "SOFT 1" and tools:
                t = tools[min(self.tool_cursor, len(tools) - 1)].tool
                _, msg = self.backend.run_mdi(f"T{t} M6 G43 H{t}")
                self._log(msg)
            elif key == "SOFT 2":
                self.tool_subview = "H"
            elif key == "SOFT 3":
                self.tool_subview = "D"
            elif key == "SOFT 4":
                self.tool_subview = "E"
            elif key == "SOFT 5":
                _, msg = self.backend.run_mdi("G43")
                self._log(msg)
            elif key == "SOFT 6":
                _, msg = self.backend.run_mdi("G49")
                self._log(msg)
            elif key == "SOFT 7":
                if self.tool_subview != "MENU":
                    self.tool_subview = "MENU"
                else:
                    self._set_mode("MENU")
            return

        if self.mode == "LEARN":
            if key == "SOFT 1":
                self._exec_mdi()
            elif key == "SOFT 2":
                self.mdi_buf = ""
            elif key == "SOFT 3":
                if self._program_edit_inhibited():
                    self._log("PROGRAM EDIT INHIBITED (PI1)")
                    return
                st = self.backend.poll()
                pos = st.pos_work
                blk = ProgBlock("1", {
                    "X": f"{pos[0]:.4f}",
                    "Y": f"{pos[1]:.4f}",
                    "Z": f"{pos[2]:.4f}",
                    "F": "12.0",
                }, seq=next_inserted_seq(self.prog_blocks, len(self.prog_blocks) - 1))
                self.prog_blocks.append(blk)
                self.prog_idx = len(self.prog_blocks) - 1
                self._log(f"TAUGHT N{format_block_seq(blk, self.prog_idx)} X{pos[0]:.3f} Y{pos[1]:.3f}")
            elif key == "SOFT 4":
                self._load_editor_to_cnc()
            elif key == "SOFT 5":
                self.backend.home_all()
                self._log("HOME ALL")
            elif key == "SOFT 6":
                self.coord_view = "MACH" if self.coord_view == "WORK" else "WORK"
                self.pos_display = "MACH+PZS+FIX+TL" if self.coord_view == "WORK" else "MACH"
            elif key == "SOFT 7":
                if self._machine_needs_enable():
                    self._enable_machine()
                else:
                    self._set_mode("AUTO")
            return

        if self.mode == "CATALOG":
            files = self.backend.list_catalog()
            if key == "SOFT LEFT":
                if files:
                    self.cat_cursor = max(0, min(len(files) - 1, self.cat_cursor) - 1)
                else:
                    self.cat_cursor = 0
            elif key == "SOFT RIGHT" and files:
                self.cat_cursor = min(len(files) - 1, self.cat_cursor + 1)
            elif key == "SOFT 1" and files:
                self.cat_cursor = (self.cat_cursor + 1) % len(files)
            elif key == "SOFT 2" and files:
                if self._block_load_if_running():
                    return
                p = files[min(self.cat_cursor, len(files) - 1)]
                try:
                    txt = p.read_text(encoding="utf-8", errors="replace")
                except OSError as exc:
                    self._log(f"READ ERR: {exc}")
                    return
                u, eo = self.backend._resolve_file_translate_args(p)
                ok, msg = self.backend.load_program_file(p)
                self.program_status = msg
                self._log(msg)
                if ok:
                    eff_u = self.backend.program_initial_units_hint() or u
                    self._loaded_units, self._loaded_extra_offsets = eff_u, (dict(eo) if eo else None)
                    self._sync_loaded_dp_program(txt, p.name)
                    self._set_mode("AUTO")
            elif key == "SOFT 3" and files:
                p = files[min(self.cat_cursor, len(files) - 1)]
                self._open_catalog_file_for_edit(p)
            elif key == "SOFT 4":
                self._loaded_units = "mm" if bool(getattr(self.backend, "ini_is_metric", False)) else "inch"
                self._loaded_extra_offsets = None
                self.prog_name, self.prog_blocks = _parse_dp_blocks(build_dp_program("P0000001", _default_starter_blocks()))
                self.part_id = self.prog_name
                self.prog_idx = 0
                self.meta_version += 1
                self._set_mode("PROGRAM")
                self._sync_prog_scroll(animate=False)
            elif key == "SOFT 5":
                self._set_mode("DELETE")
                self.delete_mode = "FILE"
            elif key == "SOFT 6" and files:
                if self._block_load_if_running():
                    return
                p = files[min(self.cat_cursor, len(files) - 1)]
                try:
                    txt = p.read_text(encoding="utf-8", errors="replace")
                except OSError as exc:
                    self._log(f"READ ERR: {exc}")
                    return
                u, eo = self.backend._resolve_file_translate_args(p)
                ok, msg = self.backend.load_program_file(p)
                if ok:
                    eff_u = self.backend.program_initial_units_hint() or u
                    self._loaded_units, self._loaded_extra_offsets = eff_u, (dict(eo) if eo else None)
                    self._sync_loaded_dp_program(txt, p.name)
                    self._set_mode("GRAPHICS")
                else:
                    self._log(msg)
            elif key == "SOFT 7":
                if self._machine_needs_enable():
                    self._enable_machine()
                else:
                    self._set_mode("AUTO")
            return

        if self.mode == "DELETE":
            if self.delete_mode == "EVENTS":
                if key == "SOFT 1":
                    self._commit_delete_range()
                elif key == "SOFT 2":
                    self.delete_mode = "FILE"
                    self.delete_confirm = False
                elif key == "SOFT 7":
                    self._set_mode("CATALOG")
                return
            files = self.backend.list_catalog()
            if key == "SOFT 1" and files:
                if not self.delete_confirm:
                    self.delete_confirm = True
                else:
                    p = files[min(self.cat_cursor, len(files) - 1)]
                    try:
                        p.unlink()
                        p.with_suffix(".args").unlink(missing_ok=True)
                        self.cat_cursor = max(0, self.cat_cursor - 1)
                        self._log(f"DELETED {p.name}")
                    except OSError as exc:
                        self._log(f"DEL ERR: {exc}")
                    self.delete_confirm = False
            elif key == "SOFT 2":
                if self.delete_confirm:
                    self.delete_confirm = False
                else:
                    self.delete_mode = "EVENTS"
            elif key == "SOFT LEFT" and files:
                self.cat_cursor = (self.cat_cursor - 1) % len(files)
                self.cat_num_buf = ""
                self.delete_confirm = False
            elif key == "SOFT RIGHT" and files:
                self.cat_cursor = (self.cat_cursor + 1) % len(files)
                self.cat_num_buf = ""
                self.delete_confirm = False
            elif key == "SOFT 7":
                self._set_mode("CATALOG")
            return

        if self.mode == "TR":
            if key == "SOFT 1":
                if self._block_load_if_running():
                    return
                info = self.backend.program_info()
                if info["source_text"]:
                    ok, msg = self.backend.load_program_text(
                        info["source_text"],
                        name=info["title"] or "COM1.DP",
                        units=self._loaded_units,
                        extra_offsets=self._loaded_extra_offsets,
                    )
                    self.program_status = msg
                    self._log(msg)
                    if ok:
                        self._sync_loaded_dp_program(info["source_text"], info["title"] or "COM1.DP")
                        self._set_mode("AUTO")
                else:
                    self._log("READY: SEND PROGRAM FROM WEB PANEL")
            elif key == "SOFT 2":
                self.program_status = "ABORTED"
            elif key == "SOFT 3":
                self._set_mode("AUTO")
            elif key == "SOFT 4":
                self._set_mode("CATALOG")
            elif key == "SOFT 7":
                self._set_mode("MENU")
            return

        if self.mode == "GRAPHICS":
            if key == "SOFT 1":
                self.gfx_view = "XY"
            elif key == "SOFT 2":
                self.gfx_view = "XZ"
            elif key == "SOFT 3":
                self.gfx_view = "YZ"
            elif key == "SOFT 4":
                self.gfx_view = "ISO"
            elif key == "SOFT 5":
                self.gfx_zoom = min(8.0, round(self.gfx_zoom * 1.4, 2))
            elif key == "SOFT 6":
                self.gfx_zoom = max(0.25, round(self.gfx_zoom / 1.4, 2))
            elif key == "SOFT 7":
                ret = "AUTO" if self.prev_mode == "GRAPHICS" else self.prev_mode
                self._set_mode(ret)
            return

        if self.mode == "TERMINAL":
            if key == "SOFT 2":
                self._set_mode("PROGRAM")
            elif key == "SOFT 3":
                self._set_mode("AUTO")
            elif key == "SOFT 7":
                self._set_mode("MENU")
            return

        if self.mode == "FAULT":
            if self.fault_subview == "STATUS":
                if key == "SOFT 1":
                    self.fault_subview = "FAULTS"
                elif key == "SOFT 2":
                    self.fault_subview = "IO"
                elif key == "SOFT 4":
                    self.fault_subview = "SYSTEM"
                elif key == "SOFT 5":
                    nxt = not self.backend.poll().optional_stop
                    self.backend.set_optional_stop(nxt)
                    self._log(f"OPTIONAL STOP {'ON' if nxt else 'OFF'}")
                elif key == "SOFT 6":
                    nxt = not self.backend.poll().block_delete
                    self.backend.set_block_delete(nxt)
                    self._log(f"BLOCK DELETE {'ON' if nxt else 'OFF'}")
                elif key == "SOFT 7":
                    self._set_mode(self.prev_mode)
                return
            if key == "SOFT 1":
                self.fault_subview = "STATUS"
            elif key == "SOFT 2":
                self.fault_subview = "IO"
            elif key == "SOFT 3":
                self.backend.clear_errors()
                self.fault_subview = "FAULTS"
                self._log("FAULTS CLEARED")
            elif key == "SOFT 4":
                self.fault_subview = "SYSTEM"
            elif key == "SOFT 5":
                self._enable_machine()
            elif key == "SOFT 6":
                self.backend.set_estop(False)
                self._log("ESTOP RESET")
            elif key == "SOFT 7":
                self._set_mode(self.prev_mode)
            return

    # ------------------------------------------------------------------
    # Mode key handlers
    # ------------------------------------------------------------------
    def _key_menu(self, key: str) -> None:
        target = {
            "0": "JOG",
            "1": "AUTO",
            "2": "SINGLE",
            "3": "PROGRAM",
            "4": "EDIT",
            "5": "SETUP",
            "6": "TOOLS",
            "7": "LEARN",
            "8": "TR",
            "C": "CATALOG",
            "D": "DELETE",
            "G": "GRAPHICS",
            "T": "TERMINAL",
        }.get(key)
        if target:
            self._set_mode(target)
            self._log(f"MODE {target}")

    def _key_jog(self, key: str) -> None:
        if key in JOG_RATE_MAP:
            self.jog_rate_key = key
            self.jog_step_key = ""
            self.jog_selected_item = key
            self.jog_zero_set = False
            self._log(self._jog_rate_label(key))
        elif key in JOG_STEP_MAP:
            self.jog_step_key = key
            self.jog_selected_item = key
            self.jog_zero_set = False
            self._log(self._jog_step_label(key))
        elif key == "9":
            self.jog_zero_set = not self.jog_zero_set
            self.jog_selected_item = "9" if self.jog_zero_set else (self.jog_step_key or self.jog_rate_key)
            self._log("ZERO SET: PRESS X, Y, OR Z" if self.jog_zero_set else "ZERO SET OFF")
        elif self.jog_zero_set and key in ("X", "Y", "Z"):
            idx = {"X": 0, "Y": 1, "Z": 2}[key]
            _, msg = self.backend.zero_axis(idx)
            self.jog_zero_set = False
            self.jog_selected_item = self.jog_step_key or self.jog_rate_key
            self._log(msg)
        elif self.jog_zero_set and key == "ENTER":
            ok0, msg0 = self.backend.zero_axis(0)
            ok1, msg1 = self.backend.zero_axis(1)
            self.jog_zero_set = False
            self.jog_selected_item = self.jog_step_key or self.jog_rate_key
            if ok0 and ok1:
                self._log("PART ZERO SHIFT: ZEROED X & Y")
            else:
                self._log(msg0 if not ok0 else msg1)
        elif key == "H":
            self.jog_selected_item = "H"
            st = self.backend.poll()
            if st.estop or not st.machine_on:
                self._log("MACHINE OFF / ESTOP — CANNOT HOME")
            elif not st.all_homed:
                self.backend.home_all()
                self._log("HOME ALL")
            else:
                # the web console's question whether machine Z 0 is up (server.py, _home_is_down)
                down = getattr(self, "home_is_down", None)
                ok_z, msg_z = (False, down(st)) if down and down(st) else self.backend.run_mdi("G90 G53 G0 Z0")
                if not ok_z:
                    self._log(msg_z)
                else:
                    ok, msg = self.backend.run_mdi("G90 G53 G0 X0 Y0")
                    self._log("HOME RETURN (G53)" if ok else msg)
        elif key == "M":
            self.jog_selected_item = "M"
            self.coord_view = "MACH" if self.coord_view == "WORK" else "WORK"
            self.pos_display = "MACH+PZS+FIX+TL" if self.coord_view == "WORK" else "MACH"
            self._log(f"POS: {self.pos_display}")
        elif key == "R":
            self.ref_mode = not self.ref_mode
            self.jog_selected_item = "R" if self.ref_mode else self.jog_rate_key
            self._log("REFERENCE ZERO: PRESS AXIS +" if self.ref_mode else "REFERENCE ZERO OFF")
        elif key == "CLEAR":
            st = self.backend.poll()
            self.jog_origin = st.pos_work if self.coord_view == "WORK" else st.pos_mach
            self._log("DISTANCE MOVED CLEARED")

    def _key_auto(self, key: str) -> None:
        if key == "G":
            self._set_mode("GRAPHICS")
        elif key == "CLEAR":
            self.auto_scroll = None

    def _exec_mdi(self) -> bool:
        line = self.mdi_buf.strip()
        if not line:
            return False
        ok, msg = self.backend.run_mdi(line)
        self.mdi_history.append(f"{line} -> {'OK' if ok else msg}")
        self.mdi_history = self.mdi_history[-50:]
        self._log(msg)
        if ok:
            self.mdi_buf = ""
        return bool(ok)

    def _key_learn(self, key: str) -> None:
        if key == "ENTER":
            self._exec_mdi()
        elif key == "CLEAR":
            self.mdi_buf = self.mdi_buf[:-1]
        elif key == "INCR":
            self.mdi_buf += " "
        elif len(key) == 1 and (key.isalnum() or key in ".-/"):
            if len(self.mdi_buf) < 42:
                self.mdi_buf += key

    def _commit_prog_field(self) -> None:
        if not self.prog_letter or not self.prog_blocks or self._program_edit_inhibited():
            self.prog_letter = ""
            self.prog_val = ""
            return
        self.prog_idx = max(0, min(self.prog_idx, len(self.prog_blocks) - 1))
        blk = self.prog_blocks[self.prog_idx]
        if self.prog_val != "":
            blk.fields[self.prog_letter] = self.prog_val
            blk.raw_override = None
        self.prog_letter = ""
        self.prog_val = ""

    def _current_dp_text(self) -> str:
        lines = [blk.format(i + 1) for i, blk in enumerate(self.prog_blocks)]
        return build_dp_program(self.prog_name, lines, include_end=True)

    def _key_program(self, key: str) -> None:
        if key == "EVENT TYPE":
            self._commit_prog_field()
            self.event_picker = not self.event_picker
            return
        if not self.prog_blocks:
            return
        self.prog_idx = max(0, min(self.prog_idx, len(self.prog_blocks) - 1))
        if self.event_picker:
            if key in AUTH_EVENT_BY_ID:
                if self._program_edit_inhibited():
                    return
                spec = AUTH_EVENT_BY_ID[key]
                self.prog_blocks[self.prog_idx] = ProgBlock(
                    key, {f.letter: f.default for f in spec.fields}
                )
                self.event_picker = False
                self.prog_letter = spec.fields[0].letter if spec.fields else ""
                self.prog_val = ""
                self._log(f"EVENT {spec.screen_title}")
            elif key == "CLEAR":
                self.event_picker = False
            return

        blk = self.prog_blocks[self.prog_idx]
        spec = AUTH_EVENT_BY_ID.get(blk.event_id)
        allowed = {f.letter for f in spec.fields} if spec else set()

        if key == "NEXT EVENT":
            self._commit_prog_field()
            if self.prog_idx < len(self.prog_blocks) - 1:
                self.prog_idx += 1
            else:
                if self._program_edit_inhibited():
                    return
                s0 = AUTH_EVENT_BY_ID["0"]
                seq_s = next_inserted_seq(self.prog_blocks, len(self.prog_blocks) - 1)
                self.prog_blocks.append(ProgBlock("0", {f.letter: f.default for f in s0.fields}, seq=seq_s))
                self.prog_idx = len(self.prog_blocks) - 1
            self._sync_prog_scroll(animate=True)
            return
        if key == "ENTER":
            if self.prog_val != "" and self._program_edit_inhibited():
                self.prog_val = ""
                return
            self._commit_prog_field()
            return
        if key == "CLEAR":
            if self.prog_val:
                self.prog_val = self.prog_val[:-1]
            elif self.prog_letter:
                if self._program_edit_inhibited():
                    return
                blk.fields[self.prog_letter] = ""
                self.prog_letter = ""
            return

        # Free-form text/EIA events accept all letters & symbols directly
        if blk.event_id in ("T", "E"):
            if self._program_edit_inhibited():
                return
            self.prog_letter = blk.event_id
            if key == "INCR":
                self.prog_val += " "
            elif len(key) == 1:
                self.prog_val += key
            return

        if key == "INCR" and self.prog_letter:
            if self._program_edit_inhibited():
                return
            if not self.prog_val.endswith("/"):
                self.prog_val += "/"
            return
        if key in allowed and (not self.prog_letter or key.isalpha()):
            self._commit_prog_field()
            self.prog_letter = key
            self.prog_val = ""
            return
        if self.prog_letter and len(key) == 1 and (key.isdigit() or key in ".-/"):
            if self._program_edit_inhibited():
                return
            self.prog_val += key

    def _edit_insert(self, ch: str) -> None:
        if self._program_edit_inhibited():
            return
        pos = max(0, min(len(self.edit_line_buf), self.edit_char_idx))
        self.edit_line_buf = self.edit_line_buf[:pos] + ch + self.edit_line_buf[pos:]
        self.edit_char_idx = pos + len(ch)

    def _commit_edit_line(self) -> None:
        if self.edit_line_buf == self.edit_backup:
            return
        if self._program_edit_inhibited():
            return
        raw = self.edit_line_buf.strip()
        if not raw:
            return
        if not raw.endswith("$"):
            raw += "$"
        parsed = _parse_single_dp_line(raw)
        if parsed is not None:
            self.prog_blocks[self.prog_idx] = parsed
            self.edit_line_buf = raw
            self.edit_backup = raw
            self._log(f"COMMITTED BLOCK N{format_block_seq(parsed, self.prog_idx)}")
        else:
            # Keep user edit verbatim if syntax is custom EIA/header
            self.prog_blocks[self.prog_idx].raw_override = raw
            self.edit_line_buf = raw
            self.edit_backup = raw
            self._log("SAVED RAW BLOCK TEXT")

    def _key_edit(self, key: str) -> None:
        if key == "EVENT TYPE":
            self._commit_edit_line()
            self._set_mode("PROGRAM")
            self.event_picker = False
        elif key == "NEXT EVENT":
            self._commit_edit_line()
            self.prog_idx = (self.prog_idx + 1) % len(self.prog_blocks)
            self._sync_edit_buf()
        elif key == "ENTER":
            self._commit_edit_line()
        elif key == "CLEAR":
            if self._program_edit_inhibited():
                return
            if self.edit_line_buf and self.edit_char_idx > 0:
                idx = self.edit_char_idx - 1
                self.edit_line_buf = self.edit_line_buf[:idx] + self.edit_line_buf[idx + 1:]
                self.edit_char_idx = idx
        elif key == "INCR":
            self._edit_insert("/")
        elif len(key) == 1 and (key.isalnum() or key in ".-/"):
            self._edit_insert(key)

    def _key_catalog(self, key: str) -> None:
        files = self.backend.list_catalog()
        if not files:
            return
        if key.isdigit():
            self.cat_num_buf = (self.cat_num_buf + key)[-3:]
            idx = int(self.cat_num_buf) - 1
            if 0 <= idx < len(files):
                self.cat_cursor = idx
        elif key == "CLEAR":
            self.cat_num_buf = ""
        elif len(key) == 1 and "A" <= key <= "Z" and not self.cat_num_buf:
            n_files = len(files)
            for off in range(1, n_files + 1):
                cand = (self.cat_cursor + off) % n_files
                if files[cand].stem.upper().startswith(key):
                    self.cat_cursor = cand
                    break
        elif key == "ENTER":
            self.cat_num_buf = ""
            p = files[min(self.cat_cursor, len(files) - 1)]
            try:
                txt = p.read_text(encoding="utf-8", errors="replace")
            except OSError as exc:
                self._log(f"READ ERR: {exc}")
                return
            if p.suffix.lower() == ".dp" or _looks_like_dp_text(txt):
                self._open_catalog_file_for_edit(p, txt=txt)
                return
            if self._block_load_if_running():
                return
            u, eo = self.backend._resolve_file_translate_args(p)
            ok, msg = self.backend.load_program_file(p)
            self.program_status = msg
            self._log(msg)
            if ok:
                eff_u = self.backend.program_initial_units_hint() or u
                self._loaded_units, self._loaded_extra_offsets = eff_u, (dict(eo) if eo else None)
                self._sync_loaded_dp_program(txt, p.name)
                self._set_mode("AUTO")

    def _commit_delete_range(self) -> None:
        if self._program_edit_inhibited():
            return
        if not self.delete_first_n:
            self._log("ENTER FIRST N (PRESS F + NUMBER)")
            return
        try:
            f_val = float(self.delete_first_n)
            l_val = float(self.delete_last_n) if self.delete_last_n else f_val
        except ValueError:
            self._log("INVALID N RANGE")
            return
        lo, hi = min(f_val, l_val), max(f_val, l_val)
        kept = [
            blk for i, blk in enumerate(self.prog_blocks)
            if not (lo - 1e-6 <= _seq_num_for_block(blk, i) <= hi + 1e-6)
        ]
        if len(kept) == len(self.prog_blocks):
            self._log(f"NO EVENTS IN N{lo}..N{hi}")
            return
        if not kept:
            s0 = AUTH_EVENT_BY_ID["0"]
            kept = [ProgBlock("0", {f.letter: f.default for f in s0.fields})]
        removed = len(self.prog_blocks) - len(kept)
        self.prog_blocks = kept
        self.prog_idx = min(self.prog_idx, len(self.prog_blocks) - 1)
        self.delete_first_n = ""
        self.delete_last_n = ""
        self._log(f"DELETED {removed} EVENT(S) N{lo}..N{hi}")

    def _key_delete(self, key: str) -> None:
        if self.delete_mode == "EVENTS":
            if key == "F":
                self.delete_field = "F"
            elif key == "L":
                self.delete_field = "L"
            elif key.isdigit() or key == ".":
                cur_val = self.delete_last_n if self.delete_field == "L" else self.delete_first_n
                if key == "." and "." in cur_val:
                    return
                nxt = (cur_val + key)[-6:]
                if self.delete_field == "L":
                    self.delete_last_n = nxt
                else:
                    self.delete_first_n = nxt
            elif key == "CLEAR":
                if self.delete_field == "L":
                    self.delete_last_n = ""
                else:
                    self.delete_first_n = ""
            elif key == "ENTER":
                if self.delete_field == "F" and self.delete_first_n and not self.delete_last_n:
                    self.delete_field = "L"
                else:
                    self._commit_delete_range()
            return
        files = self.backend.list_catalog()
        if not files:
            return
        if key.isdigit():
            self.cat_num_buf = (self.cat_num_buf + key)[-3:]
            idx = int(self.cat_num_buf) - 1
            if 0 <= idx < len(files):
                self.cat_cursor = idx
                self.delete_confirm = False
        elif key == "ENTER":
            self.delete_confirm = True
        elif key == "CLEAR":
            self.cat_num_buf = ""
            self.delete_confirm = False

    def _key_setup(self, key: str) -> None:
        if len(key) == 1 and (key.isalnum() or key in ".-"):
            self.setup_buf = (self.setup_buf + key)[-12:]
        elif key == "CLEAR":
            self.setup_buf = ""
        elif key == "ENTER" and self.setup_buf:
            code = self.setup_buf
            self.setup_buf = ""
            if code in ("SM0", "SM1"):
                _, msg = self.backend.run_mdi("G20" if code == "SM0" else "G21")
                self._log(msg)
            elif code in ("PI0", "PI1"):
                self.setup_pi = code
                self._log(f"PROGRAM INPUT {code}")
            elif code in ("TM0", "TM1", "TM2", "TM3", "TM4", "TM5"):
                prev_tm = self.setup_tm
                self.setup_tm = code
                if prev_tm == "TM3" and code != "TM3":
                    self.reset_dry_run()
                self._log(f"TEST MODE {code}")
            elif code in ("MX0", "MX1"):
                self.setup_mx = code
            elif code in ("MY0", "MY1"):
                self.setup_my = code
            elif code in ("AA0", "AA1"):
                self.setup_aa = code
            elif re.match(r"^P[XY][+-]?(?:\d+\.?\d*|\.\d+)$", code):
                axis = code[1]
                val = float(code[2:])
                val_s = f"{val:.6f}".rstrip("0").rstrip(".") or "0"
                st = self.backend.poll()
                p_idx = max(1, min(9, int(st.g5x_index or 1)))
                _, msg = self.backend.run_mdi(f"G10 L20 P{p_idx} {axis}{val_s}")
                self._log(f"PART OFFSET {axis}={val_s}" if msg else f"SET UP {code}")
            elif code.startswith("E") and code[1:].isdigit():
                _, msg = self.backend.select_wcs(int(code[1:]))
                self._log(msg)
            elif code.isdigit() and 1 <= int(code) <= 9:
                _, msg = self.backend.select_wcs(int(code))
                self._log(msg)
            else:
                self._log(f"UNKNOWN SETUP CODE: {code}")

    def _key_tools(self, key: str) -> None:
        if key in ("H", "D", "E") and (self.tool_subview == "MENU" or not self.tool_num_buf):
            self.tool_subview = key
            self.tool_num_buf = ""
            self._log(f"TOOL TABLE: {key}")
            return

        if self.tool_subview == "E":
            if key in tuple(str(i) for i in range(1, 10)):
                self.wcs_cursor = int(key) - 1
            elif key == "ENTER":
                _, msg = self.backend.select_wcs(self.wcs_cursor + 1)
                self._log(msg)
            return

        tools = self.backend.read_tool_table()
        if key.isdigit():
            self.tool_num_buf = (self.tool_num_buf + key)[-3:]
        elif key == "CLEAR":
            self.tool_num_buf = ""
        elif key == "ENTER":
            tno = int(self.tool_num_buf) if self.tool_num_buf else (
                tools[min(self.tool_cursor, len(tools) - 1)].tool if tools else 0
            )
            self.tool_num_buf = ""
            if tno > 0:
                _, msg = self.backend.run_mdi(f"T{tno} M6 G43 H{tno}")
                self._log(msg)

    def _key_tr(self, key: str) -> None:
        if key in ("S", "T") or (self.tr_buf and key.isdigit()):
            self.tr_buf = (self.tr_buf + key)[-2:]
        elif key == "CLEAR":
            self.tr_buf = ""
        elif key == "ENTER" and len(self.tr_buf) == 2:
            if self.tr_buf.startswith("S"):
                self.tr_source = self.tr_buf
            elif self.tr_buf.startswith("T"):
                self.tr_target = self.tr_buf
            self._log(f"T/R {self.tr_source} -> {self.tr_target}")
            self.tr_buf = ""

    def _key_graphics(self, key: str) -> None:
        if key == "P":
            self.gfx_buf = "P"
            return
        if self.gfx_buf == "P" and key in ("0", "1", "2", "3"):
            self.gfx_view = {"0": "XY", "1": "XZ", "2": "YZ", "3": "ISO"}[key]
            self.gfx_buf = ""
            self._log(f"GRAPHICS PLANE P{key}-{self.gfx_view}")
            return
        self.gfx_buf = ""
        if key in ("1", "2", "3", "4"):
            self.gfx_view = {"1": "XY", "2": "XZ", "3": "YZ", "4": "ISO"}[key]

    def _key_terminal(self, key: str) -> None:
        if len(key) == 1 and key.isalnum():
            self.term_buf = (self.term_buf + key)[-2:]
        elif key == "ENTER" and re.match(r"^B[1-8]$", self.term_buf):
            self.term_baud = self.term_buf
            self.term_buf = ""
        elif key == "CLEAR":
            self.term_buf = ""

    def _key_fault(self, key: str) -> None:
        if key == "CLEAR":
            self.backend.clear_errors()
            self._log("FAULTS CLEARED")

    # ------------------------------------------------------------------
    # Machine panel controls
    # ------------------------------------------------------------------
    def jog(self, axis: str, on: bool) -> None:
        if axis not in JOG_AXES:
            raise ValueError(f"Unknown jog axis: {axis}")
        axis_idx = {"X": 0, "Y": 1, "Z": 2}[axis[0]]
        direction = 1 if axis[1] == "+" else -1
        try:
            with self._lock:
                if on:
                    self.reset_dry_run()
                    if self.mode not in ("JOG", "START"):
                        self._set_mode("JOG")
                self.jog_held[axis] = bool(on)
                if self.ref_mode:
                    if on and direction > 0:
                        self.backend.home_axis(axis_idx)
                        self._log(f"HOME {axis[0]}")
                    self._bump()
                    return

                step = self.jog_step_inches()
                if not on:
                    if step == 0.0 or axis_idx in self._jog_active_continuous:
                        self._jog_active_continuous.discard(axis_idx)
                        self.backend.jog_stop(axis_idx)
                    self._bump()
                    return

                vel = self.jog_vel_ips()
                if step == 0.0:
                    self._jog_active_continuous.add(axis_idx)
                    self.backend.jog_continuous(axis_idx, direction, vel_ips=vel)
                else:
                    self._jog_active_continuous.discard(axis_idx)
                    self.backend.jog_increment(axis_idx, direction * step, vel_ips=vel)
                self._bump()
        finally:
            self.notify_change()

    def turn_handwheel(self, detents: int) -> int:
        detents = int(detents)
        if detents == 0:
            return 0
        try:
            with self._lock:
                self.reset_dry_run()
                st = self.backend.poll()
                if st.estop or not st.machine_on:
                    self._log("MPG BLOCKED: SERVO OFF / E-STOP")
                    self._bump()
                    return 0
                if st.interp_state != "IDLE":
                    self._log("MPG BLOCKED: PROGRAM RUNNING")
                    self._bump()
                    return 0
                if self.setup_tm == "TM3":
                    self._log("MPG INHIBITED (TM3)")
                    self._bump()
                    return 0
                if self.mode not in ("JOG", "START"):
                    self._log("HANDWHEEL REQUIRES JOG MODE")
                    self._bump()
                    return 0
                axis_idx = 0 if self.handwheel_axis is None else self.handwheel_axis
                if self.handwheel_axis is None:
                    self.handwheel_axis = 0
                is_metric = bool(getattr(self.backend, "ini_is_metric", False))
                step = self.jog_step_inches() or (0.01 if is_metric else 0.001)
                vel = 12.0 if is_metric else 0.5
                self.backend.jog_increment(axis_idx, detents * step, vel_ips=vel)
                self._log(f"MPG {'XYZ'[axis_idx]} {detents:+d}x{step:g}")
                self._bump()
                return detents
        finally:
            self.notify_change()

    def set_override(self, feed: int | None = None, spindle: int | None = None) -> dict[str, int]:
        try:
            with self._lock:
                if feed is not None:
                    self.backend.set_feed_override(OVERRIDE_CLAMP["feed"](int(feed)))
                if spindle is not None:
                    self.backend.set_spindle_override(OVERRIDE_CLAMP["spindle"](int(spindle)))
                st = self.backend.poll()
                self._bump()
                return {"feed": st.feed_override, "spindle": st.spindle_override}
        finally:
            self.notify_change()

    def cycle_start(self) -> bool:
        try:
            with self._lock:
                st_live = self.backend.poll()
                # A tool change in progress is always answered, also in TM3 (SIMULATE): LinuxCNC
                # is waiting in M6 and a dry run started here would leave it waiting for ever.
                live_wait = bool(st_live.tool_change) or ((self.setup_tm != "TM3") and bool(st_live.paused))
                is_single = (self.mode == "SINGLE") or self.single_block
                if not live_wait and self.is_dry_run_mode():
                    return self.start_dry_run(single_block=is_single, notify=False)
                self.reset_dry_run()
                if self.backend.confirm_tool_change():
                    self._log("TOOL CHANGE CONFIRMED (CYCLE START)")
                    self._bump()
                    return True
                if self.mode == "LEARN" and self.mdi_buf.strip() and not st_live.paused:
                    ok = self._exec_mdi()
                    self._bump()
                    return ok
                if self.mode not in ("AUTO", "SINGLE", "START", "JOG") and not st_live.paused:
                    self._log(f"SWITCH TO AUTO OR SINGLE TO RUN (IN {self.mode})")
                    self._bump()
                    return False
                if self.setup_tm == "TM2":
                    self._log("TM2 Z-INHIBIT IS DISPLAY-ONLY ON LINUXCNC")
                ok = self.backend.cycle_start(single_block=is_single)
                self._log("CYCLE START" if ok else "CYCLE START BLOCKED")
                self._bump()
                return ok
        finally:
            self.notify_change()

    def motion_stop(self) -> bool:
        try:
            with self._lock:
                st = self.backend.poll()
                if (
                    self.gfx_sim_active
                    and not self.gfx_sim_paused
                    and (self.setup_tm == "TM3" or st.interp_state == "IDLE")
                ):
                    self.gfx_sim_paused = True
                    self._log("DRY RUN PAUSED")
                    self._bump()
                    return True
                ok = self.backend.motion_stop()
                self._log("MOTION STOP")
                self._bump()
                return ok
        finally:
            self.notify_change()

    def set_spindle(self, selector: str | None = None, brake: str | None = None) -> dict:
        try:
            with self._lock:
                self.backend.set_spindle(selector=selector, brake=brake)
                st = self.backend.poll()
                self._bump()
                return {
                    "run": st.spindle_dir,
                    "rpm": int(round(st.spindle_rpm)),
                    "brake": st.spindle_brake,
                    "selector": st.spindle_selector,
                }
        finally:
            self.notify_change()

    def set_coolant(self, selector: str) -> dict:
        try:
            with self._lock:
                self.backend.set_coolant(selector)
                st = self.backend.poll()
                self._bump()
                return {
                    "flood": st.coolant_flood,
                    "mist": st.coolant_mist,
                    "selector": st.coolant_selector,
                }
        finally:
            self.notify_change()

    def set_estop(self, on: bool) -> bool:
        try:
            with self._lock:
                self._estop_button_held = bool(on)
                ok = self.backend.set_estop(bool(on))
                self._log("EMERGENCY STOP" if on else "ESTOP RELEASED (PRESS RESET OR MACHINE ON)")
                self._bump()
                return ok
        finally:
            self.notify_change()

    def load_program(self, text: str, name: str = "COM1.DP", setup: bool = True) -> tuple[bool, str]:
        try:
            with self._lock:
                st_chk = self.backend.poll()
                if st_chk.interp_state != "IDLE":
                    msg = f"Cannot load while machine is {st_chk.interp_state} — stop motion first"
                    self._log(msg)
                    self._bump()
                    return False, msg
                self.reset_dry_run()
                if setup:
                    self._set_mode("TR")
                self.program_status = "translating / opening in LinuxCNC..."
                u = "mm" if "metric" in name.lower() else "inch"
                ok, msg = self.backend.load_program_text(
                    text, name=name, units=u
                )
                self.program_status = msg if ok else f"error: {msg}"
                if ok:
                    self._loaded_units = self.backend.program_initial_units_hint() or u
                    self._loaded_extra_offsets = None
                    self._sync_loaded_dp_program(text, name)
                self._log(msg)
                if ok:
                    self._set_mode("AUTO")
                self._bump()
                return ok, msg
        finally:
            self.notify_change()

    def status_dict(self) -> dict:
        with self._lock:
            st = self.backend.poll()
            can_info = self.can_status_fn() if self.can_status_fn else None
            plc_lines = list(self.plc_log[-5:])
            if st.errors:
                plc_lines = (plc_lines + [f"LCNC: {e}" for e in st.errors])[-5:]
            return {
                "servo_per_s": st.servo_per_s,
                "plc": plc_lines,
                "qemu_running": st.connected,
                "backend": st.backend_name,
                "mode": self.mode,
                "screen_blank": False,
                "estop": st.estop,
                "machine_on": st.machine_on,
                "overtravel": st.overtravel,
                "spindle": {
                    "run": st.spindle_dir,
                    "rpm": int(round(st.spindle_rpm)),
                    "brake": st.spindle_brake,
                    "selector": st.spindle_selector,
                },
                "coolant": {
                    "flood": st.coolant_flood,
                    "mist": st.coolant_mist,
                    "selector": st.coolant_selector,
                },
                "tool": {
                    "tool": st.tool_in_spindle,
                    "change": st.tool_change,
                    "requested": st.tool_change_number,
                },
                "program": self.program_status,
                "can": can_info,
            }

    # ------------------------------------------------------------------
    # Conversational Voice / AI Edit + Undo Engine (no remote motion)
    # ------------------------------------------------------------------
    @staticmethod
    def _clone_prog_blocks(blocks: list[ProgBlock]) -> list[ProgBlock]:
        return [
            ProgBlock(
                event_id=b.event_id,
                fields=dict(b.fields),
                raw_override=b.raw_override,
                seq=b.seq,
                deleted=b.deleted,
                event_slash=b.event_slash,
                extra_words=list(b.extra_words),
            )
            for b in blocks
        ]

    @staticmethod
    def _required_fields_for_event(event_id: str, fields: dict[str, str]) -> list[str]:
        eid = (event_id or "").strip().upper()
        has = lambda k: bool(str(fields.get(k, "")).strip())
        if eid == "3":
            return [k for k in ("X", "Y", "Z") if not has(k)]
        if eid == "4":
            return [k for k in ("R", "Z") if not has(k)]
        if eid == "5":
            return [k for k in ("R", "H", "Z") if not has(k)]
        if eid == "2":
            missing: list[str] = []
            if not (has("X") or has("Y") or has("A") or has("B")):
                missing.append("X")
            if not (has("I") or has("J") or has("R")):
                missing.append("I")
            return missing
        if eid == "C":
            missing = []
            if not has("L"):
                missing.append("L")
            if not (has("R") or (has("I") and has("J"))):
                missing.append("R")
            return missing
        if eid == "X":
            return [k for k in ("G", "Z") if not has(k)]
        return []

    @staticmethod
    def _is_trailing_shutdown_block(blk: ProgBlock) -> bool:
        eid = (blk.event_id or "").upper()
        if eid == "9":
            m_vals = {blk.fields.get("M", "").strip().upper().lstrip("0") or "0"}
            for ek, ev in blk.extra_words:
                if ek.upper() == "M":
                    m_vals.add(ev.strip().upper().lstrip("0") or "0")
            # M0 / M2 / M5 / M9 / M30 shutdown lines
            if m_vals & {"0", "2", "5", "9", "30"} and not (m_vals - {"0", "2", "5", "9", "30", ""}):
                return True
        return False

    def _find_block_index_by_seq(self, target_seq: str | None) -> int | None:
        if not self.prog_blocks:
            return None
        if target_seq is None or not str(target_seq).strip():
            return max(0, min(self.prog_idx, len(self.prog_blocks) - 1))
        ts = str(target_seq).strip().upper()
        if ts.startswith("N"):
            ts = ts[1:].strip()
        for idx, blk in enumerate(self.prog_blocks):
            if format_block_seq(blk, idx).upper() == ts:
                return idx
        try:
            target_f = float(ts)
            for idx, blk in enumerate(self.prog_blocks):
                if abs(_seq_num_for_block(blk, idx) - target_f) < 1e-6:
                    return idx
        except ValueError:
            pass
        return None

    def _default_insert_after_index(self) -> int:
        n = len(self.prog_blocks)
        if n == 0:
            return -1
        cut = n - 1
        while cut >= 0 and self._is_trailing_shutdown_block(self.prog_blocks[cut]):
            cut -= 1
        # Also step before a pure Z-only final retract right above shutdown M5/M30
        if (
            cut >= 1
            and cut < n - 1
            and self.prog_blocks[cut].event_id == "0"
            and set(k for k, v in self.prog_blocks[cut].fields.items() if str(v).strip()) <= {"Z"}
        ):
            cut -= 1
        return cut

    def undo_state(self) -> tuple:
        """The program as it is now, for push_undo()."""
        return (self.prog_name, self._clone_prog_blocks(self.prog_blocks), int(self.prog_idx),
                (self._loaded_units, dict(self._loaded_extra_offsets) if self._loaded_extra_offsets else None))

    def push_undo(self, before: tuple) -> None:
        """One step for UNDO: back to `before`. Call with the lock held."""
        self._voice_undo_stack.append(before)
        self._undo_files.pop(len(self._voice_undo_stack) - 1, None)
        if len(self._voice_undo_stack) > 25:
            self._voice_undo_stack = self._voice_undo_stack[-25:]
            self._undo_files = {k - 1: v for k, v in self._undo_files.items() if k > 0}

    def _push_voice_undo_locked(self) -> None:
        self.push_undo(self.undo_state())

    def undo_restores(self, files: list[tuple[Path, bytes]]) -> None:
        """These files as they were belong to the newest step: undoing it writes them back."""
        with self._lock:
            if self._voice_undo_stack and files:
                self._undo_files[len(self._voice_undo_stack) - 1] = list(files)

    def _referenced_seqs_locked(self) -> set[str]:
        refs: set[str] = set()
        for blk in self.prog_blocks:
            eid = (blk.event_id or "").upper()
            if eid == "6":
                f_val = str(blk.fields.get("F", "")).strip().upper().lstrip("N")
                if f_val:
                    refs.add(f_val)
            elif eid == "7":
                for key in ("F", "L"):
                    v = str(blk.fields.get(key, "")).strip().upper().lstrip("N")
                    if v:
                        refs.add(v)
        return refs

    @staticmethod
    def _set_block_seq(blk: ProgBlock, seq_str: str) -> None:
        blk.seq = seq_str
        if blk.raw_override is not None:
            blk.raw_override = re.sub(
                r"^(\s*(?:/\s*)?)N\s*\d+(?:\.\d*)?",
                rf"\1N{seq_str}",
                blk.raw_override,
                count=1,
            )

    def undo_depth(self) -> int:
        with self._lock:
            return len(self._voice_undo_stack)

    def program_blocks_snapshot(self) -> dict:
        with self._lock:
            blocks = []
            for idx, blk in enumerate(self.prog_blocks):
                seq_s = format_block_seq(blk, idx)
                blocks.append({
                    "index": idx,
                    "seq": seq_s,
                    "event_id": blk.event_id,
                    "fields": dict(blk.fields),
                    "line": blk.format(idx + 1),
                })
            return {
                "prog_name": self.prog_name,
                "prog_idx": int(self.prog_idx),
                "mode": self.mode,
                "units": self._loaded_units,
                "undo_depth": len(self._voice_undo_stack),
                "blocks": blocks,
            }

    def _reload_backend_preserving_cursor_locked(self, dp_text: str, pname: str, target_idx: int, missing_fields: list[str], focus_crt: bool) -> None:
        st_cur = self.backend.poll()
        if st_cur.interp_state == "IDLE":
            self.backend.load_program_text(
                dp_text,
                name=f"{pname}.DP",
                units=self._loaded_units,
                extra_offsets=self._loaded_extra_offsets,
            )
            self._sync_loaded_dp_program(dp_text, f"{pname}.DP")
        self.prog_idx = max(0, min(target_idx, max(0, len(self.prog_blocks) - 1)))
        self.event_picker = False
        if focus_crt and self.mode not in ("PROGRAM", "EDIT", "GRAPHICS"):
            self._set_mode("PROGRAM")
        if missing_fields:
            self.prog_letter = missing_fields[0]
            self.prog_val = ""
        else:
            self.prog_letter = ""
            self.prog_val = ""
        self._sync_edit_buf()
        self._sync_prog_scroll(animate=False)

    def undo_program_edit(self, auto_load: bool = True) -> dict:
        try:
            with self._lock:
                if not self._voice_undo_stack:
                    return {"ok": False, "message": "Nothing to undo", "undo_depth": 0}
                files = self._undo_files.pop(len(self._voice_undo_stack) - 1, [])
                prev_name, prev_blocks, prev_idx, (self._loaded_units, self._loaded_extra_offsets) = self._voice_undo_stack.pop()
                for path, data in files:
                    try:
                        path.write_bytes(data)
                    except OSError as exc:
                        self._log(f"UNDO: {path.name} NOT RESTORED ({exc.strerror})")
                self.prog_name = prev_name
                self.prog_blocks = self._clone_prog_blocks(prev_blocks)
                self.prog_idx = max(0, min(prev_idx, max(0, len(self.prog_blocks) - 1)))
                self.prog_letter = ""
                self.prog_val = ""
                self.event_picker = False
                self._sync_edit_buf()
                self._sync_prog_scroll(animate=False)
                dp_text = self._current_dp_text()
                res = validate_dp_program(dp_text, units=self._loaded_units, name=f"{self.prog_name}.DP", extra_offsets=self._loaded_extra_offsets)
                if res.ok and auto_load:
                    self._reload_backend_preserving_cursor_locked(
                        dp_text, self.prog_name, self.prog_idx, [], focus_crt=False
                    )
                self._log("VOICE UNDO")
                self._bump()
                return {
                    "ok": True,
                    "valid": bool(res.ok),
                    "message": "Reverted last edit",
                    "undo_depth": len(self._voice_undo_stack),
                    "dp_text": dp_text,
                }
        finally:
            self.notify_change()

    def apply_program_edit(
        self,
        action: str,
        *,
        event_id: str = "",
        fields: dict[str, str] | None = None,
        after_seq: str | None = None,
        target_seq: str | None = None,
        blocks: list[dict] | None = None,
        prog_name: str | None = None,
        crt_mode: str | None = None,
        focus_crt: bool = True,
        auto_load: bool = True,
        source: str = "voice",
        units: str | None = None,
        expect_text: str | None = None,
    ) -> dict:
        act = (action or "").strip().lower()
        if act == "undo":
            return self.undo_program_edit(auto_load=auto_load)

        safe_crt_modes = {
            "AUTO", "SINGLE", "JOG", "LEARN", "PROGRAM", "EDIT",
            "SETUP", "TOOLS", "CATALOG", "GRAPHICS", "TERMINAL", "FAULT", "MENU",
        }
        try:
            with self._lock:
                if act == "set_mode":
                    want_mode = (crt_mode or "").strip().upper()
                    if want_mode == "MDI":
                        want_mode = "LEARN"
                    elif want_mode == "FAULTS":
                        want_mode = "FAULT"
                    if want_mode not in safe_crt_modes:
                        return {"ok": False, "message": f"Unsupported CRT mode '{want_mode}'"}
                    self.iso_assist = False
                    self._set_mode(want_mode)
                    if want_mode == "TOOLS":
                        self.tool_subview = "H"
                    elif want_mode == "FAULT":
                        self.fault_subview = "FAULTS"
                    self._log(f"{source.upper()}: SCREEN -> {want_mode}")
                    self._bump()
                    return {
                        "ok": True,
                        "action": "set_mode",
                        "mode": want_mode,
                        "message": f"Switched CRT to {want_mode}",
                        "undo_depth": len(self._voice_undo_stack),
                    }

                if self._program_edit_inhibited():
                    return {"ok": False, "message": "Program input inhibited (PI1 — set PI0 in 5-SET UP)"}
                if expect_text is not None and self._current_dp_text() != expect_text:
                    return {"ok": False, "changed": True, "message": "The program was changed meanwhile"}

                def _clean_fields(raw_map: dict | None) -> dict[str, str]:
                    out: dict[str, str] = {}
                    if not isinstance(raw_map, dict):
                        return out
                    for k, v in raw_map.items():
                        ks = re.sub(r"[^A-Z0-9]", "", str(k or "").strip().upper())
                        if not ks or v is None:
                            continue
                        ks = ks[0]
                        vs = str(v).replace("\r", "").replace("\n", "").replace("$", "").strip()
                        out[ks] = vs
                    return out

                missing_fields: list[str] = []
                target_idx = self.prog_idx

                if act == "insert":
                    eid = (event_id or "").strip().upper()
                    if eid not in AUTH_EVENT_BY_ID:
                        return {"ok": False, "message": f"Unknown ConvoMill event '{eid}'"}
                    clean_f = {k: v for k, v in _clean_fields(fields).items() if v != ""}
                    self._push_voice_undo_locked()
                    is_auto_insert = (
                        after_seq is None or str(after_seq).strip().lower() in ("", "auto")
                    )
                    if after_seq is not None and str(after_seq).strip().lower() == "end":
                        ins_after = len(self.prog_blocks) - 1
                    elif not is_auto_insert:
                        found = self._find_block_index_by_seq(after_seq)
                        ins_after = found if found is not None else self._default_insert_after_index()
                    else:
                        ins_after = self._default_insert_after_index()

                    insert_pos = max(0, min(len(self.prog_blocks), ins_after + 1))
                    trailing = self.prog_blocks[insert_pos:]
                    trailing_seqs = {
                        format_block_seq(b, insert_pos + i).upper()
                        for i, b in enumerate(trailing)
                    }
                    can_bump_trailing = (
                        is_auto_insert
                        and bool(trailing)
                        and not (trailing_seqs & self._referenced_seqs_locked())
                    )
                    if can_bump_trailing:
                        base_n = (
                            int(math.floor(_seq_num_for_block(self.prog_blocks[ins_after], ins_after))) + 1
                            if ins_after >= 0
                            else 1
                        )
                        seq_s = str(base_n)
                        new_blk = ProgBlock(eid, clean_f, seq=seq_s)
                        self.prog_blocks.insert(insert_pos, new_blk)
                        for off, tblk in enumerate(self.prog_blocks[insert_pos + 1 :], start=1):
                            self._set_block_seq(tblk, str(base_n + off))
                    else:
                        seq_s = next_inserted_seq(self.prog_blocks, ins_after)
                        new_blk = ProgBlock(eid, clean_f, seq=seq_s)
                        self.prog_blocks.insert(insert_pos, new_blk)
                    target_idx = insert_pos
                    missing_fields = self._required_fields_for_event(eid, clean_f)
                    verb = f"Added N{seq_s}({eid})"

                elif act == "renumber":
                    self._push_voice_undo_locked()
                    old_to_new: dict[str, str] = {}
                    for idx, blk in enumerate(self.prog_blocks):
                        old_s = format_block_seq(blk, idx).upper()
                        old_to_new[old_s] = str(idx + 1)
                    for idx, blk in enumerate(self.prog_blocks):
                        new_s = str(idx + 1)
                        self._set_block_seq(blk, new_s)
                        beid = (blk.event_id or "").upper()
                        if beid in ("6", "7"):
                            for rkey in (("F",) if beid == "6" else ("F", "L")):
                                raw_ref = str(blk.fields.get(rkey, "")).strip().upper().lstrip("N")
                                if raw_ref in old_to_new:
                                    blk.fields[rkey] = old_to_new[raw_ref]
                    target_idx = max(0, min(self.prog_idx, max(0, len(self.prog_blocks) - 1)))
                    verb = f"Renumbered {len(self.prog_blocks)} blocks (N1..N{len(self.prog_blocks)})"

                elif act in ("edit", "update"):
                    idx = self._find_block_index_by_seq(target_seq)
                    if idx is None:
                        return {"ok": False, "message": f"Block N{target_seq} not found"}
                    clean_f = _clean_fields(fields)
                    if not clean_f:
                        return {"ok": False, "message": "No fields supplied to edit"}
                    self._push_voice_undo_locked()
                    blk = self.prog_blocks[idx]
                    merged = dict(blk.fields)
                    for fk, fv in clean_f.items():
                        if fv == "":
                            merged.pop(fk, None)
                        else:
                            merged[fk] = fv
                    blk.fields = merged
                    blk.raw_override = None
                    target_idx = idx
                    missing_fields = self._required_fields_for_event(blk.event_id, merged)
                    seq_s = format_block_seq(blk, idx)
                    verb = f"Updated N{seq_s}({blk.event_id})"

                elif act == "delete":
                    idx = self._find_block_index_by_seq(target_seq)
                    if idx is None:
                        return {"ok": False, "message": f"Block N{target_seq} not found"}
                    self._push_voice_undo_locked()
                    removed = self.prog_blocks.pop(idx)
                    rem_seq = format_block_seq(removed, idx)
                    if not self.prog_blocks:
                        self.prog_blocks = [ProgBlock("0", {"X": "0.0", "Y": "0.0", "Z": "0.5", "G": "0"}, seq="1")]
                    target_idx = max(0, min(idx, len(self.prog_blocks) - 1))
                    verb = f"Deleted N{rem_seq}({removed.event_id})"

                elif act == "replace_all":
                    if not isinstance(blocks, list) or not blocks:
                        return {"ok": False, "message": "replace_all requires a non-empty 'blocks' list"}
                    self._push_voice_undo_locked()
                    new_blocks: list[ProgBlock] = []
                    for i, item in enumerate(blocks):
                        if isinstance(item, ProgBlock):     # already parsed (the web console's text editor)
                            new_blocks.append(item)
                            continue
                        if not isinstance(item, dict):
                            raise ValueError(f"Block #{i + 1} must be an object")
                        eid = str(item.get("event_id", item.get("event", "0"))).strip().upper()
                        if eid not in AUTH_EVENT_BY_ID:
                            raise ValueError(f"Unknown event '{eid}' in block #{i + 1}")
                        clean_f = {k: v for k, v in _clean_fields(item.get("fields")).items() if v != ""}
                        raw_seq = item.get("seq")
                        seq_s = str(raw_seq).strip() if raw_seq is not None and str(raw_seq).strip() else str(i + 1)
                        more = [(str(k), str(v)) for k, v in (item.get("extra_words") or [])]
                        new_blocks.append(ProgBlock(eid, clean_f, seq=seq_s, deleted=bool(item.get("deleted")), event_slash=bool(item.get("event_slash")), extra_words=more))
                    if prog_name:
                        clean_pn = re.sub(r"[^A-Z0-9_-]", "", str(prog_name).upper())[:8]
                        if clean_pn:
                            self.prog_name = clean_pn
                            self.part_id = clean_pn
                    if units is not None:           # another program, not an edit: what the one before began in is no matter
                        self._loaded_units, self._loaded_extra_offsets = ("mm" if units == "mm" else "inch"), None
                    self.prog_blocks = new_blocks
                    target_idx = 0
                    verb = f"Loaded {len(new_blocks)} blocks into {self.prog_name}"

                else:
                    return {"ok": False, "message": f"Unsupported action '{action}'"}

                dp_text = self._current_dp_text()
                res = validate_dp_program(dp_text, units=self._loaded_units, name=f"{self.prog_name}.DP", extra_offsets=self._loaded_extra_offsets)
                if auto_load and res.ok:
                    self._reload_backend_preserving_cursor_locked(
                        dp_text, self.prog_name, target_idx, missing_fields, focus_crt=focus_crt
                    )
                else:
                    self.prog_idx = max(0, min(target_idx, max(0, len(self.prog_blocks) - 1)))
                    self.event_picker = False
                    if focus_crt and self.mode not in ("PROGRAM", "EDIT", "GRAPHICS"):
                        self._set_mode("PROGRAM")
                    if missing_fields:
                        self.prog_letter = missing_fields[0]
                        self.prog_val = ""
                    else:
                        self.prog_letter = ""
                        self.prog_val = ""
                    self._sync_edit_buf()
                    self._sync_prog_scroll(animate=False)

                cur_blk = self.prog_blocks[self.prog_idx]
                cur_seq = format_block_seq(cur_blk, self.prog_idx)
                dp_line = cur_blk.format(self.prog_idx + 1)
                msg = verb
                if missing_fields:
                    msg += f" — missing {', '.join(missing_fields)}"
                elif not res.ok and res.errors:
                    msg += f" — {res.errors[0]}"
                self._log(f"{source.upper()}: {msg}")
                self._bump()
                return {
                    "ok": True,
                    "valid": bool(res.ok),
                    "action": act,
                    "message": msg,
                    "prog_name": self.prog_name,
                    "seq": cur_seq,
                    "block_index": self.prog_idx,
                    "dp_line": dp_line,
                    "missing_fields": missing_fields,
                    "errors": [str(e) for e in getattr(res, "errors", [])],
                    "warnings": [str(w) for w in getattr(res, "warnings", [])],
                    "dp_text": dp_text,
                    "undo_depth": len(self._voice_undo_stack),
                }
        finally:
            self.notify_change()
