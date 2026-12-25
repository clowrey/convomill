"""The ConvoMill event table: every event id, word letter and meaning lives here.

The original control's manual is not available. Each entry says where its meaning comes from
(the format research notes (not in this repository) has the evidence behind every tag except post/toc/handoff):

    post     a CAM post processor's output (mostly Autodesk Fusion's post for the classic control)
    toc      table of contents of the classic control/50/60 customer manual (1995)
    handoff  the owner's notes (classic control/50M/60M manual, classic control forum posts)
    real     a real program line that loaded or ran (research-notes)
    stated   a forum user said so, no program to back it (research-notes)
    snippet  a search engine's summary of a manual copy (research-notes): unverified wording
    guess    inferred: our best reading. Check it against the manual and change it here

A correction from the real manual is a one-line change in this file: the handlers in emit.py
only use the parameter *names* (second field), never the letters. A word whose source is
"guess" makes the translator print a warning (once per program, event and letter) so nobody
mistakes a guessed meaning for a known one.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class WordDef:
    letter: str
    name: str                 # parameter name the handler uses
    meaning: str
    src: str = "post"         # post | toc | handoff | real | stated | snippet | guess
    axis: str | None = None   # "x" | "y" | "z": a coordinate; a trailing "/" makes it incremental
    unsupported: bool = False  # known (or listed) word the translator cannot do: error if used
    ignored: bool = False     # word with no LinuxCNC meaning (or an unknown one): warning, no effect
    slash: str | None = None  # what a trailing "/" means if not "incremental from the position":
    #                           "chipbreak" (K), "from_w" (Z = W + value), "angle" (Rotate C)
    repeat: bool = False      # the letter may appear more than once (a list)


@dataclass(frozen=True)
class EventDef:
    id: str                   # the character between the parentheses, e.g. "0", "T"
    key: str                  # handler name in emit.py
    name: str
    src: str
    status: str               # done | partial | guess | unsupported | ignored
    words: tuple
    output: str               # what it becomes in LinuxCNC
    note: str = ""
    header_words: bool = True  # accept the generic header words (HEADER_WORDS) too

    def word(self, letter):
        for w in self.words:
            if w.letter == letter:
                return w
        return None


def _w(letter, name, meaning, src="post", **kw):
    return WordDef(letter, name, meaning, src, **kw)


SOURCES = {
    "post": "CAM post processor output (Autodesk Fusion post for the classic control, chorca, FreeCAD)",
    "toc": "table of contents of the classic control/50/60 manual",
    "handoff": "the owner's notes",
    "real": "real program line (research-notes)",
    "stated": "forum statement (research-notes)",
    "snippet": "search summary of a manual copy (research-notes), unverified",
    "guess": "inferred, not confirmed: check against the manual",
}

# Words any event may carry ("header words") [handoff]. Where an event defines the same
# letter itself (D = direction in Arc Mill, H = holes in Bolt Circle), the event meaning wins.
HEADER_WORDS = (
    _w("E", "hdr_offset", "fixture (work) offset 1-14", "handoff"),
    _w("H", "hdr_h", "tool length offset number", "handoff"),
    _w("D", "hdr_d", "tool diameter offset number", "handoff"),
    _w("T", "hdr_tool", "tool; 3-4 digits = tool + offset (T0202); T355355 = tool 355 of a long table", "handoff"),
    _w("S", "hdr_rpm", "spindle rpm", "handoff"),
    _w("F", "hdr_feed", "feed", "handoff"),
)

EVENTS = (
    EventDef("0", "position", "Position", "real", "done", (
        _w("X", "x", "X target / hole X", "real", axis="x"),
        _w("Y", "y", "Y target / hole Y", "real", axis="y"),
        _w("Z", "z", "Z target; the hole bottom while a cycle is active", "real", axis="z"),
        _w("F", "feed", "feed (modal; the cycle's feed)", "real"),
        _w("G", "cycle", "cycle (see CYCLES), modal until (0)G0", "real"),
        _w("W", "r1", "1st reference plane, abs Z: rapid to, feed from", "real", axis="z"),
        _w("K", "peck", "peck depth; K.../ = chip break (open question 6)", "real",
           slash="chipbreak"),
        _w("Q", "pclr", "peck clearance: rapid back down to this far above the last peck",
           "real"),
        _w("L", "dwell", "dwell at the bottom, seconds", "post"),
        _w("O", "r2", "2nd reference plane, abs Z: retract height between holes", "real",
           axis="z"),
        # [guess] polar positioning by analogy with the Repeat polar step; D stays the
        # header word (tool diameter offset)
        _w("P", "polar_p", "polar position: plane", "guess", unsupported=True),  # [guess]
        _w("V", "polar_v", "polar position: vector angle", "guess", unsupported=True),  # [guess]
    ), "G0 (Z up first, Z down last), o<dp_hole> per hole while a cycle is active, "
       "G92 for G6 (load position)"),

    EventDef("1", "linear", "Linear Mill", "real", "done", (
        _w("X", "x", "end point X", "real", axis="x"),
        _w("Y", "y", "end point Y", "real", axis="y"),
        _w("Z", "z", "end point Z", "real", axis="z"),
        _w("F", "feed", "feed (modal)", "real"),
        _w("P", "plane", "plane: 0 XY, 1 YZ, 2 ZX (modal)", "post"),
        _w("C", "crc", "cutter compensation: C0 off, C1 left (G41), C2 right (G42)", "real"),
    ), "G1, G41/G42 D<n> on the move that turns compensation on, G40 on the one that ends it",
        "polar, inverse-time feed, auto corner radius and wait-for-in-position exist "
        "(research-notes 1.12); their letters are unknown"),

    EventDef("2", "arc", "Arc Mill", "real", "done", (
        _w("X", "x", "end point X", "real", axis="x"),
        _w("Y", "y", "end point Y", "real", axis="y"),
        _w("Z", "z", "end point Z (helix when it changes in P0)", "real", axis="z"),
        _w("I", "i", "centre X (absolute)", "real", axis="x"),
        _w("J", "j", "centre Y (absolute)", "real", axis="y"),
        _w("K", "k", "centre Z (absolute)", "post", axis="z"),
        _w("D", "dir", "direction: D0 CW, D1 CCW", "real"),
        _w("P", "plane", "plane: 0 XY (I J), 1 YZ (J K), 2 ZX (I K) (modal)", "post"),
        _w("F", "feed", "feed (modal)", "real"),
        _w("C", "crc", "cutter compensation C0/C1/C2 (as Linear)", "real"),
        # A/B: the letters are real (A0B360); the angle convention is open question 15
        # A/B are in a real line; the angle rules are a [guess] (open question 15)
        _w("A", "a_start", "start angle about I J; degrees CCW from +X [guess]", "real"),
        _w("B", "a_end", "end angle; degrees CCW from +X, swept in direction D, beyond 360 "
           "for more turns [guess]", "real"),
        _w("R", "rad", "arc radius (alternative to I/J/K centre)", "real"),
        _w("E", "end_rad", "end radius (spiral arc: not supported)", "real", unsupported=True),
        _w("G", "arc_g", "meaning unknown (G0 in a real line)", "real", ignored=True),
    ), "G2/G3 in G17/G19/G18 with incremental I J K (centre - start, G91.1); A/B angle "
       "form computed",
        "a 'uniform radius increase' option (spiral arcs for cam profiles) exists "
        "(research-notes 1.12); its letter is unknown, so start and end must be on one circle"),

    EventDef("3", "frame", "Frame Mill", "real", "done", (
        _w("X", "w", "width along X from the start corner", "real"),
        _w("Y", "h", "height along Y from the start corner", "real"),
        _w("R", "cr", "corner radius; the real control stops with fault 036 without it (R0 = sharp)", "real"),
        _w("G", "mode", "G0 frame, G7 pocket", "real"),
        _w("J", "overlap", "pocket stepover (max step per ring; omitted = 0.6 x tool dia)",
           "real"),
        _w("C", "comp", "C0 tool centre on the line, C1 left, C2 right of the direction",
           "real"),
        _w("Z", "z", "depth, abs Z; Z.../ = W + value", "real", axis="z",
           slash="from_w"),
        _w("W", "r1", "1st reference plane, abs Z", "real", axis="z"),
        _w("O", "r2", "2nd reference plane, abs Z", "real", axis="z"),
        _w("D", "dir", "direction: D0 CW (also when left out, M3 or M4), D1 CCW", "real"),
        _w("P", "fp", "plunge feed", "real"),
        _w("K", "peck", "depth per pass", "real"),
        _w("F", "feed", "milling feed", "real"),
        _w("V", "ff", "finish feed rate", "real"),
        _w("L", "fin", "finish allowance on the walls (L.../ = walls only)", "real",
           slash="wall_only"),
    ), "o<dp_frame> (centre = start corner + half the size)",
        "starts at lower-left corner and returns to entry XY (verified on classic control ROM)"),

    EventDef("4", "circle", "Circle Mill", "real", "done", (
        _w("X", "x", "centre X (X0./ = current position)", "real", axis="x"),
        _w("Y", "y", "centre Y", "real", axis="y"),
        _w("Z", "z", "bottom depth, abs Z; Z.../ = W + value", "real", axis="z",
           slash="from_w"),
        _w("W", "r1", "1st reference plane, abs Z", "real", axis="z"),
        _w("O", "r2", "2nd reference plane, abs Z", "real", axis="z"),
        _w("R", "rad", "radius (finished)", "real"),
        _w("D", "dir", "direction: D0 CW (also when left out, M3 or M4), D1 CCW", "real"),
        _w("C", "comp", "C0 tool centre on the circle, C1 left, C2 right of the direction",
           "real"),
        _w("G", "mode", "G0 circle, G7 pocket", "real"),
        _w("A", "overlap_ang", "overlap angle (degrees)", "real", ignored=True),
        _w("J", "overlap", "pocket stepover (max step per ring; omitted = 0.6 x tool dia)",
           "real"),
        _w("K", "peck", "depth per pass", "real"),
        _w("P", "fp", "plunge feed", "real"),
        _w("F", "feed", "milling feed", "real"),
        _w("V", "ff", "finish feed rate", "real"),
        _w("L", "fin", "finish allowance (L.../ = walls only, no floor pass)", "real",
           slash="wall_only"),
    ), "o<dp_circle> (starts at 6 o'clock -Y and ends back at entry XY)",
        "start/end at 6 o'clock, CW/CCW from D (blank = D0), inside/outside from C+D, Z/ from W, G7 rings "
        "and the return to entry XY at max(W, O) verified on the classic control executive in the emulator"),

    EventDef("5", "bolt_circle", "Bolt Circle", "real", "partial", (
        _w("X", "x", "centre X; omitted = previous Bolt Circle / current position", "real", axis="x"),
        _w("Y", "y", "centre Y; omitted = previous Bolt Circle / current position", "real", axis="y"),
        _w("R", "rad", "bolt circle radius", "real"),
        _w("A", "a0", "angle of the first hole, degrees CCW from +X", "real"),
        _w("H", "holes", "holes: H<declared>.<processed> (H16.16; H8 = all 8)", "real"),
        _w("G", "cycle", "hole cycle (as Position)", "real"),
        _w("Z", "z", "hole bottom", "real", axis="z"),
        _w("W", "r1", "1st reference plane", "real", axis="z"),
        _w("K", "peck", "peck depth; K.../ = chip break", "real", slash="chipbreak"),
        _w("F", "feed", "feed", "real"),
        _w("Q", "pclr", "peck clearance (as Position)", "real"),
        _w("O", "r2", "2nd reference plane (as Position)", "real", axis="z"),
        _w("L", "dwell", "dwell, seconds (as Position)", "real"),
    ), "o<dp_bolt_circle>",
        "skip hole: a manual summary says skip patterns take several Bolt Circle events "
        "[snippet], but an owner lists 'skip hole' among its data (research-notes 1.12); no "
        "letter is known. Cycle words not given come from the active Position cycle [guess]"),

    EventDef("6", "repeat", "Repeat", "real", "done", (
        _w("F", "first", "first block (N number); the range ends at the block before this "
           "Repeat", "real"),
        _w("T", "times", "number of repetitions after the first run", "real"),
        _w("X", "dx", "X step per repeat", "snippet"),
        _w("Y", "dy", "Y step per repeat", "snippet"),
        _w("Z", "dz", "Z step per repeat", "snippet"),
        _w("P", "pplane", "polar step: plane (0 XY)", "snippet"),
        _w("V", "pang", "polar step: vector angle, degrees", "snippet"),
        _w("D", "pdist", "polar step: distance", "snippet"),
        _w("C", "crot", "rotary step, degrees, about the Rotate centre", "snippet"),
    ), "expanded inline: blocks F..(Repeat - 1) run T more times, pass k shifted/rotated k steps",
        "T counts the runs after the first one (REPEAT_COUNT_INCLUDES_FIRST = False, verified on classic control ROM)",
        header_words=False),

    EventDef("7", "subroutine", "Subroutine", "real", "done", (
        _w("F", "first", "first block (N number)", "real"),
        _w("L", "last", "last block (N number)", "real"),
    ), "expanded inline: blocks F..L, then the block after the call", header_words=False),

    EventDef("8", "dwell", "Dwell", "post", "done", (
        _w("L", "dwell", "seconds"),
    ), "G4 P<seconds>"),

    EventDef("9", "mfunc", "M Function", "real", "done", (
        _w("M", "m", "M code", "real", repeat=True),
        _w("S", "rpm", "spindle rpm", "real"),
        _w("T", "tool", "tool (T0202 = tool 2, offset 2)", "real"),
        _w("E", "offset", "fixture offset 1-14 (E0 cancels)", "real"),
        _w("H", "h", "tool length offset number (H&D option)", "stated"),
        _w("D", "d", "tool diameter offset number (H&D option)", "stated"),
        _w("L", "h", "tool length offset number (classic control/20 name for H)", "stated"),
    ), "M codes per M_CODES, S, T<n> M6 G43 H<n>, E1-E9 -> G54..G59.3",
        "rotary axis indexing is also an M Function option (research-notes 1.12): not known"),

    EventDef("T", "text", "Text", "real", "done", (), "(comment), or (MSG, ...) with --text-msg",
             header_words=False),

    EventDef("E", "eia", "EIA", "real", "done", (), "ISO G-code converted per EIA_G_CODES",
             header_words=False),

    EventDef("S", "setup", "Set Up", "real", "done", (
        _w("P", "units", "units: P0 inch, P1 mm (modal)", "real"),
        _w("A", "sx", "X part offset (modal, from the base, not cumulative)", "real"),
        _w("B", "sy", "Y part offset (modal)", "real"),
        _w("I", "mirx", "X symmetry: I0 normal, I1 mirror X (modal)", "real"),
        _w("J", "miry", "Y symmetry: J0 normal, J1 mirror Y (modal)", "real"),
        _w("X", "scale_xy", "X and Y scale factor (modal, default 1.0)", "real"),
        _w("Z", "scale_z", "Z scale factor (modal, default 1.0)", "real"),
        _w("F", "x_hi_lim", "X high travel limit (enforced by LinuxCNC INI)", "real", ignored=True),
        _w("G", "x_lo_lim", "X low travel limit (enforced by LinuxCNC INI)", "real", ignored=True),
        _w("T", "y_hi_lim", "Y high travel limit (enforced by LinuxCNC INI)", "real", ignored=True),
        _w("W", "y_lo_lim", "Y low travel limit (enforced by LinuxCNC INI)", "real", ignored=True),
        _w("M", "z_hi_lim", "Z high travel limit (enforced by LinuxCNC INI)", "real", ignored=True),
        _w("L", "z_lo_lim", "Z low travel limit (enforced by LinuxCNC INI)", "real", ignored=True),
    ), "G20/G21 and the translator transform stack (shift, mirror, scale)",
        "omitted fields retain their previous values (verified on classic control ROM); an empty "
        "(S)$ resets offset, scale and mirror",
        header_words=False),

    EventDef("R", "rotate", "Rotate", "stated", "done", (
        _w("C", "angle", "angle, degrees CCW; C.../ = from the previous angle; C0 = off",
           "stated", slash="angle"),
        _w("X", "cx", "centre X (omitted = the previous Rotate's centre [guess])", "stated"),
        _w("Y", "cy", "centre Y", "stated"),
        _w("P", "rplane", "plane (only 0, XY, is translated)", "toc"),
        _w("Z", "rz", "unknown", "toc", ignored=True),
    ), "translator transform stack: the following geometry is rotated about X Y",
        "each Rotate replaces the previous angle (C/ adds to it)", header_words=False),

    # Cavity Mill: real 06b_event_C swept-profile trough (R/D/L/I/A/B/C/S/T/J/K/F/G)
    # plus legacy placeholder shape mode when X/Y/Z/W/T0..2 are programmed.
    EventDef("C", "cavity", "Cavity Mill", "real", "done", (
        _w("G", "cv_g", "G8 concave (cavity), G9 convex: modal", "real"),
        _w("R", "rad", "start radius (or legacy sphere/toroid radius)", "real"),
        _w("D", "rmin", "end radius (or legacy toroid channel radius)", "real"),
        _w("L", "depth", "length along Y (or legacy linear floor Z)", "real"),
        _w("I", "w", "linear increment (or legacy linear X size)", "real"),
        _w("A", "cv_a", "start angle (deg, 0..180)", "real"),
        _w("B", "cv_b", "end angle (deg, 0..180)", "real"),
        _w("C", "cv_c", "rotary increment (deg)", "real"),
        _w("S", "side_start", "start side wall depth", "real"),
        _w("T", "type", "end side wall depth (or legacy shape T0/T1/T2)", "real"),
        _w("J", "h", "start bottom flat (or legacy linear Y size)", "real"),
        _w("K", "dz", "end bottom flat (or legacy Z step)", "real"),
        _w("F", "feed", "feed rate", "real"),
        _w("X", "x", "legacy centre X", "guess", axis="x"),  # [guess]
        _w("Y", "y", "legacy centre Y", "guess", axis="y"),  # [guess]
        _w("Z", "ztop", "legacy top surface Z", "guess", axis="z"),  # [guess]
        _w("W", "r2", "legacy clearance / end Z", "guess", axis="z"),  # [guess]
    ), "o<dp_cavity_swept> (06b_event_C), or legacy dp_cavity_hemi / toroid / rect",
        header_words=False),

    # Probe: only the cycle list is known (manual summary); every letter is a placeholder.
    EventDef("P", "probe", "Probe", "snippet", "guess", (  # [guess] status
        _w("G", "mode", "G0 calibrate, G1 find surface, G2 find centre, G3 diameter adjust, "
           "G4 length adjust, G8 table calibrate, G9 length set", "snippet"),
        _w("X", "x", "start X", "guess", axis="x"),  # [guess]
        _w("Y", "y", "start Y", "guess", axis="y"),  # [guess]
        _w("Z", "z", "probing Z / start Z", "guess", axis="z"),  # [guess]
        _w("L", "dist", "maximum travel", "guess"),  # [guess]
        _w("F", "feed", "probe feed", "guess"),  # [guess]
        _w("D", "dia", "nominal bore diameter", "guess"),  # [guess]
        _w("W", "r2", "clearance Z", "guess", axis="z"),  # [guess]
        _w("E", "setwcs", "set this work offset (1-9) at the found point", "guess"),  # [guess]
    ), "o<dp_probe> (find surface, find centre only)", header_words=False),

    EventDef("M", "macro", "Macro Call", "handoff", "unsupported", (
        _w("P", "macro", "macro id", "toc"),
        _w("Q", "times", "times", "toc"),
    ), "not supported (stored macros): error", header_words=False),

    # Extended Conversational Cycles (G1..G19 -> o<dp_*>)
    EventDef("X", "ext_cycle", "Extended Cycle", "real", "done", (
        _w("G", "g", "extended cycle G1..G19", "real"),
        _w("X", "x", "center or start X", "real", axis="x"),
        _w("Y", "y", "center or start Y", "real", axis="y"),
        _w("Z", "z", "floor depth or final Z", "real", axis="z"),
        _w("T", "t", "top Z, ceiling Z, or tool tip dia", "real", axis="z"),
        _w("R", "r", "approach ref plane r1", "real", axis="z"),
        _w("W", "w", "clearance plane r2", "real", axis="z"),
        _w("L", "l", "primary length, diameter, or width", "real"),
        _w("H", "h", "secondary width, bottom dia, or Y count", "real"),
        _w("I", "i", "end X, X spacing, or stock width/dia", "real"),
        _w("J", "j", "end Y, Y spacing, or stock height", "real"),
        _w("C", "c", "corner radius", "real"),
        _w("A", "a", "rotation, taper, or chamfer angle deg", "real"),
        _w("S", "s", "sides, skip hole, passes, or serpentine", "real"),
        _w("N", "n", "hole count, X columns, or spring passes", "real"),
        _w("M", "m", "mode, pocket type, or hole cycle", "real"),
        _w("D", "d", "direction 0=CW 1=CCW or thread hand", "real"),
        _w("K", "k", "Z step, pitch, or cutter thickness", "real"),
        _w("P", "p", "XY stepover or peck depth", "real"),
        _w("U", "u", "finish stock, chamfer width, entry, or peck clear", "real"),
        _w("V", "v", "overhang or chip break", "real"),
        _w("E", "e", "dwell seconds", "real"),
        _w("F", "feed", "cutting feed rate: modal", "real"),
        _w("Q", "q", "plunge feed rate", "real"),
        _w("B", "b", "finish feed rate", "real"),
    ), "o<dp_*> modern conversational cycles G1..G19", header_words=False),

    EventDef("G", "graphics", "Graphics", "handoff", "ignored", (), "ignored (comment)",
             header_words=False),
)

EVENT_BY_ID = {e.id: e for e in EVENTS}

# Position-event cycles (G word): cycle -> (name, dp_hole cyc or None, source)
CYCLES = {
    0: ("off / plain rapid", 0, "real"),
    1: ("drill", 1, "real"),
    2: ("counterbore: drill, dwell L", 2, "real"),
    3: ("peck: K peck depth, K/ chip break, Q clearance", 3, "real"),
    4: ("tap, floating holder (dwell L)", 4, "post"),
    5: ("bore, feed out", 5, "post"),
    6: ("load position: origin shift with no motion (G92)", None, "real"),
    7: ("dead-spindle bore", 7, "real"),
    8: ("rigid tap (option)", 8, "snippet"),
}

# Default peck clearance (dp_hole #10) when the program gives no Q [guess]: no source gives
# the control's built-in value.
PECK_CLEARANCE = {"inch": 0.02, "mm": 0.5}

# Frame Mill pocket overlap J default [snippet]: .010 in / .254 mm.
POCKET_OVERLAP = {"inch": 0.010, "mm": 0.254}

# Probe G word -> dp_probe mode [guess]. Calibrate/adjust cycles write tool data: unsupported.
PROBE_MODES = {1: 4, 2: 5}
PROBE_UNSUPPORTED = {0: "calibrate", 3: "diameter adjust", 4: "length adjust",
                     8: "table probe calibrate", 9: "table probe length set"}

# Cavity type (T word, a placeholder letter) -> shape [guess]
CAVITY_TYPES = {0: "linear", 1: "hemisphere", 2: "toroid"}

# M codes (event 9 and EIA). Value: LinuxCNC code, or None = not translated (comment + warning).
# M6 is handled as a tool change (T<n> M6 G43 H<n>).
M_CODES = {
    0: "M0",    # program stop
    1: "M1",    # optional stop
    2: "M2",    # program end
    3: "M3",    # spindle CW
    4: "M4",    # spindle CCW
    5: "M5",    # spindle stop
    7: "M7",    # mist coolant
    8: "M8",    # flood coolant
    9: "M9",    # coolant off
    19: "M19",  # spindle orient
    30: "M30",  # program end, rewind
}

# Work offsets E1..E9 -> LinuxCNC coordinate systems (E01 = G54 ... E06 = G59 [post]).
# E10..E14 have no LinuxCNC equivalent: error, unless Options.extra_offsets gives their values
# (then G10 L2 P9 + G59.3).
WORK_OFFSETS = {1: "G54", 2: "G55", 3: "G56", 4: "G57", 5: "G58", 6: "G59",
                7: "G59.1", 8: "G59.2", 9: "G59.3"}

# EIA G codes the translator understands (research-notes 2.11).
EIA_G_CODES = {
    0: "rapid", 1: "linear", 2: "arc CW", 3: "arc CCW", 4: "dwell P (or L) seconds",
    17: "XY plane", 18: "XZ plane", 19: "YZ plane",
    20: "inch (as G70)", 21: "mm (as G71)",
    40: "comp off", 41: "comp left", 42: "comp right",
    70: "inch -> G20", 71: "mm -> G21",
    80: "cancel cycle", 81: "drill", 82: "drill, dwell L", 83: "peck K", 84: "tap",
    85: "bore, feed out",
    90: "absolute", 91: "incremental", 92: "set position (load position)",
    94: "feed per minute",
    98: "canned cycle initial Z retract", 99: "canned cycle R plane retract",
}
# EIA G codes a real classic control accepted on load but whose meaning there is unknown: a warning,
# no output. G64: a CamBam program that started N1G20G90G64G40 loaded and ran to its first arc
# (research-notes 1.2); LinuxCNC keeps its default path mode.
EIA_G_IGNORED = {64: "path mode (accepted by a real classic control; meaning there unknown)"}
# EIA canned cycle -> ConvoMill cycle number (dp_hole cyc). R = 1st reference plane,
# O = 2nd reference plane, K = peck, L (or P) = dwell [post: FreeCAD 40/50/60 post].
EIA_CYCLES = {81: 1, 82: 2, 83: 3, 84: 4, 85: 5}

# Repeat: T counts the runs after the blocks already ran once (T9 = 10 passes in all) [guess].
# Set True if T turns out to count the first run as well (open question 11).
REPEAT_COUNT_INCLUDES_FIRST = False

# Position event with X/Y and Z: Z up first then XY, or XY first then Z down. Verified on the
# classic control executive (2026-12-14): it never moves Z and
# XY together in a rapid (open question 4). When the translator does not know the current Z,
# LinuxCNC picks the order at run time from #5422. False = one simultaneous G0.
POSITION_SAFE_Z_ORDER = True

# Set Up scale (no letter known yet) would apply to X and Y only, not Z [guess].
SCALE_Z = False

# EIA lines with axis words but no G0-G3 in effect yet: moved as this motion [guess]
# (code-less lines like N13X.5/ in research-notes 2.6).
EIA_DEFAULT_MOTION = 0
