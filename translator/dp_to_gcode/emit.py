"""Per-event emitters: one ConvoMill block -> LinuxCNC G-code lines.

Every handler has the signature handler(ex, blk, p): ex is the Executor (state, output,
messages, options), blk the parsed Block, p the block's words resolved through the event
table (Params: parameter name -> value, incremental values already made absolute).
Handlers raise TranslationError for a block they cannot translate.
"""

from __future__ import annotations

import math

from . import events as E
from . import ext_cycles
from .diagnostics import TranslationError
from .geometry import EPS, Xform, norm_deg
from .state import Cycle

# Positional parameters of the linuxcnc/subroutines/ subroutines, in call order (docs/subroutines.md).
SUB_PARAMS = {
    "dp_hole": ("x", "y", "z", "r1", "r2", "cyc", "f", "dwell", "peck", "pclr", "brk", "pitch"),
    "dp_bolt_circle": ("cx", "cy", "rad", "a0", "n", "span", "skip", "z", "r1", "r2", "cyc", "f",
                       "dwell", "peck", "pclr", "brk", "pitch"),
    "dp_frame": ("cx", "cy", "w", "h", "cr", "z", "r1", "r2", "type", "dir", "f", "fp", "peck",
                 "fin", "ff", "step", "rot", "crw"),
    "dp_circle": ("cx", "cy", "dia", "z", "r1", "r2", "type", "dir", "f", "fp", "peck", "fin",
                  "ff", "step", "helix"),
    "dp_cavity_hemi": ("cx", "cy", "ztop", "rad", "dz", "f", "r2", "dir"),
    "dp_cavity_toroid": ("cx", "cy", "ztop", "rmaj", "rmin", "dz", "f", "r2"),
    "dp_cavity_rect": ("cx", "cy", "w", "h", "cr", "z", "r1", "r2", "dir", "f", "fp", "peck",
                       "fin", "ff", "step", "rot"),
    "dp_cavity_swept": ("sx", "sy", "zref", "r_start", "r_end", "length", "inc",
                        "a_start", "a_end", "s_start", "s_end", "b_start", "b_end",
                        "mode", "f", "rot"),
    "dp_oval_bowl": ("cx", "cy", "ztop", "zbot", "len_x", "wid_y", "dz", "step",
                     "rot", "f", "fp", "r2", "dir"),
    "dp_stadium_bowl": ("cx", "cy", "ztop", "zbot", "slen", "wid", "dz", "step",
                        "rot", "f", "fp", "r2", "dir"),
    "dp_dish_sphere": ("cx", "cy", "ztop", "zbot", "dia", "dz", "step", "mode",
                       "f", "fp", "r2", "dir"),
    "dp_cone_bore": ("cx", "cy", "ztop", "zbot", "tdia", "bdia", "dz", "step",
                     "mode", "f", "fp", "r2", "dir"),
    "dp_slot": ("cx", "cy", "length", "wid", "z", "r1", "r2", "rot", "dz", "step",
                "fin", "f", "fp", "ff", "dir"),
    "dp_trochoid_slot": ("cx", "cy", "length", "wid", "z", "r1", "r2", "rot",
                         "dz", "step", "f", "fp", "dir"),
    "dp_ellipse": ("cx", "cy", "len_x", "wid_y", "z", "r1", "r2", "rot", "type",
                   "dz", "step", "fin", "f", "fp", "ff", "dir"),
    "dp_polygon": ("cx", "cy", "fdia", "sides", "cr", "z", "r1", "r2", "rot",
                   "type", "dz", "step", "fin", "f", "fp", "ff", "dir"),
    "dp_keyway": ("sx", "sy", "length", "wid", "z", "r1", "r2", "rot", "dz",
                  "fin", "f", "fp", "ff", "dir"),
    "dp_face_mill": ("cx", "cy", "w", "h", "z", "r1", "r2", "rot", "dz", "step",
                     "over", "fin", "f", "fp", "ff"),
    "dp_rect_boss": ("cx", "cy", "bw", "bh", "cr", "sw", "sh", "z", "r1", "r2",
                     "rot", "dz", "step", "fin", "f", "fp", "ff", "dir"),
    "dp_circ_boss": ("cx", "cy", "bdia", "sdia", "z", "r1", "r2", "dz", "step",
                     "fin", "f", "fp", "ff", "dir"),
    "dp_helix_bore": ("cx", "cy", "dia", "z", "r1", "r2", "pitch", "fin",
                      "f", "fp", "ff", "dir"),
    "dp_thread_mill": ("cx", "cy", "mdia", "pitch", "z", "r1", "r2", "mode",
                       "hand", "passes", "f", "fp"),
    "dp_npt_thread_mill": ("cx", "cy", "mdia", "pitch", "ztop", "z", "r1", "r2",
                           "taper", "mode", "hand", "passes", "spring", "f", "fp"),
    "dp_hole_line": ("sx", "sy", "dx", "ang", "n", "skip", "z", "r1", "r2",
                     "cyc", "f", "dwell", "peck", "pclr", "brk", "pitch"),
    "dp_hole_grid": ("sx", "sy", "dx", "dy", "nx", "ny", "rot", "zig", "z", "r1",
                     "r2", "cyc", "f", "dwell", "peck", "pclr", "brk", "pitch"),
    "dp_chamfer": ("cx", "cy", "dia", "cw", "ang", "tipd", "ztop", "r1", "r2",
                   "mode", "f", "fp", "dir"),
    "dp_tslot": ("x1", "y1", "x2", "y2", "wid", "zbot", "ztop", "thk", "r1", "r2",
                 "entry", "step", "f", "fp", "ff"),
    "dp_probe": ("mode", "x", "y", "z", "dist", "f", "dia", "r2", "setwcs"),
}

_HEADER_BY_LETTER = {w.letter: w for w in E.HEADER_WORDS}
_AXES = "xyz"
_PLANE_NAMES = {0: "XY", 1: "YZ", 2: "XZ"}
# LinuxCNC comments that are commands, not comments: a Text event must not start with one.
_MAGIC_COMMENTS = ("MSG", "DEBUG", "PRINT", "LOG", "LOGOPEN", "LOGAPPEND", "LOGCLOSE",
                   "PROBEOPEN", "PROBECLOSE", "ABORT", "PY")


# ---------------------------------------------------------------------------------------------
# formatting

def fmt(v, units="inch"):
    """Number for G-code: 5 decimals in inch, 4 in mm, trailing zeros stripped."""
    d = 5 if units == "inch" else 4
    s = "%.*f" % (d, v)
    if "." in s:
        s = s.rstrip("0").rstrip(".")
    if s in ("-0", "", "-"):
        s = "0"
    return s


def comment_text(text, limit=200):
    """Text safe inside a G-code (...) comment: no parentheses, printable ASCII only."""
    out = []
    for ch in text:
        if ch == "(":
            ch = "<"
        elif ch == ")":
            ch = ">"
        elif ch == "\t":
            ch = " "
        elif not (" " <= ch <= "~"):
            ch = "?"
        out.append(ch)
    s = "".join(out).strip()
    if len(s) > limit:
        s = s[:limit - 3] + "..."
    return s


def plain_comment(text):
    """(text) that LinuxCNC will not mistake for (MSG, ...), (DEBUG, ...) and the like."""
    s = comment_text(text)
    head = s.split(",", 1)[0].strip().upper()
    if "," in s and head in _MAGIC_COMMENTS:
        s = "- " + s
    return "(%s)" % s


# ---------------------------------------------------------------------------------------------
# word resolution

class Params:
    def __init__(self):
        self.v = {}       # name -> value (or list for repeat words)
        self.words = {}   # name -> Word (last one)
        self.flags = set()  # names whose "/" means something other than incremental
        self.rel = set()  # axis names given incremental while the position is unknown: v = delta

    def __contains__(self, name):
        return name in self.v

    def get(self, name, default=None):
        return self.v.get(name, default)

    def __getitem__(self, name):
        return self.v[name]


def resolve(ex, blk, ev):
    """Map the block's words to parameter names using the event table."""
    st = ex.state
    p = Params()
    seen = set()
    guessed = []
    for w in blk.words:
        wd = ev.word(w.letter)
        if wd is None and ev.header_words:
            wd = _HEADER_BY_LETTER.get(w.letter)
        if wd is None:
            ex.warn(blk, "%s%s: letter %s is not known in a (%s) %s block: ignored"
                    % (w.letter, w.text, w.letter, ev.id, ev.name))
            continue
        if w.letter in seen and not wd.repeat:
            ex.warn(blk, "%s given more than once: the last one counts" % w.letter)
        seen.add(w.letter)
        if wd.unsupported:
            raise TranslationError("%s (%s) in a (%s) %s block is not supported"
                                   % (w, wd.meaning, ev.id, ev.name))
        if wd.ignored:
            ex.warn(blk, "%s (%s %s: %s): ignored" % (w, ev.name, w.letter, wd.meaning),
                    once=("ignored", ev.id, w.letter))
            continue
        if wd.src == "guess":
            guessed.append(wd)
        value = w.value
        if w.slash:
            if wd.slash:
                p.flags.add(wd.name)
            elif wd.axis:
                base = st.prog[_AXES.index(wd.axis)]
                if base is None:
                    p.rel.add(wd.name)     # a delta from a position nobody knows
                else:
                    value = base + value
            else:
                ex.warn(blk, "the / after %s has no meaning here: ignored" % w)
        if wd.repeat:
            p.v.setdefault(wd.name, []).append(value)
        else:
            p.v[wd.name] = value
        p.words[wd.name] = w
    new = [wd for wd in guessed if ("guess", ev.id, wd.letter) not in ex.once_keys]
    if new:
        for wd in new:
            ex.once_keys.add(("guess", ev.id, wd.letter))
        ex.warn(blk, "(%s) %s: guessed letter meaning%s, check against the manual: %s"
                % (ev.id, ev.name, "s" if len(new) > 1 else "",
                   ", ".join("%s (%s)" % (wd.letter, wd.meaning) for wd in new)))
    return p


def rel_error(p):
    name = sorted(p.rel)[0]
    w = p.words[name]
    axis_name = {"r1": "Z", "r2": "Z", "depth": "Z"}.get(name, name.upper())
    return TranslationError("%s is incremental but the current %s position is unknown"
                            % (w, axis_name))


def no_rel(p):
    if p.rel:
        raise rel_error(p)


def as_int(p, name, what):
    v = p[name]
    if abs(v - round(v)) > 1e-9:
        raise TranslationError("%s must be a whole number, got %s" % (what, p.words[name]))
    return int(round(v))


# ---------------------------------------------------------------------------------------------
# shared building blocks

def apply_header(ex, blk, p):
    """Header words an event may carry: T, H, D, E, S, F [handoff]."""
    st = ex.state
    if "hdr_tool" in p:
        tool, off = split_tool(p.words["hdr_tool"])
        if tool != st.tool:
            tool_change(ex, blk, tool, off)
        else:
            if (off or None) != st.h_offset:
                set_length_offset(ex, off, blk)
            if "hdr_d" not in p:
                st.d_offset = off if tool else None
    if "hdr_h" in p:
        h = as_int(p, "hdr_h", "H")
        if (h or None) != st.h_offset:
            set_length_offset(ex, h, blk)
    if "hdr_d" in p:
        d_val = as_int(p, "hdr_d", "D")
        if d_val < 0:
            raise TranslationError("cutter diameter offset D must be >= 0")
        st.d_offset = d_val
    if "hdr_offset" in p:
        work_offset(ex, blk, as_int(p, "hdr_offset", "E"))
    if "hdr_rpm" in p:
        if p["hdr_rpm"] < 0:
            raise TranslationError("spindle speed must be >= 0")
        st.rpm = p["hdr_rpm"]
        ex.emit("S%s" % fmt(st.rpm, "inch"))
    if "hdr_feed" in p:
        if p["hdr_feed"] < 0:
            raise TranslationError("feed must be >= 0")
        st.feed = p["hdr_feed"]


def split_tool(word):
    """T word -> (tool, offset). 3-4 digits = tool + 2-digit offset (T0202 -> 2, 2). The control knows tools up to 99;
    a bigger number, for a long tool table on this console, is written twice in three digits each (T355355 -> 355, 355)."""
    text = word.text.lstrip("+")
    if text.startswith("-"):
        raise TranslationError("negative tool number %s" % word)
    if "." in text:
        whole, frac = text.split(".", 1)
        if frac.strip("0"):
            raise TranslationError("tool number must be whole: %s" % word)
        text = whole or "0"
    if len(text) == 6 and text[:3] == text[3:] and int(text[:3]) > 99:
        return int(text[:3]), int(text[3:])
    if len(text) >= 3:
        return int(text[:-2]), int(text[-2:])
    t = int(text)
    return t, t


def set_length_offset(ex, h, blk=None):
    if h < 0:
        raise TranslationError("H%d: tool length offset must be >= 0" % h)
    norm = None if h == 0 else h
    if norm == ex.state.h_offset:
        return
    if blk is not None:
        cancel_crc(ex, blk, "the tool length offset")
    if h == 0:
        ex.emit("G49")
        ex.state.h_offset = None
    else:
        ex.emit("G43 H%d" % h)
        ex.state.h_offset = h
    ex.state.forget_position(xy=False, z=True)


def cancel_crc(ex, blk, why):
    st = ex.state
    if st.crc:
        ex.emit("G40")
        st.crc = 0
        if blk is not None:
            ex.warn(blk, "cutter compensation turned off (G40) before %s" % why)


def tool_change(ex, blk, tool, off=None):
    st = ex.state
    if off is None:
        off = tool
    cancel_crc(ex, blk, "the tool change")
    if tool == 0:
        ex.emit("T0 M6 G49")
        st.h_offset = None
    elif off == 0:
        ex.emit("T%d M6 G49" % tool)
        st.h_offset = None
    else:
        ex.emit("T%d M6 G43 H%d" % (tool, off))
        st.h_offset = off
    st.tool = tool
    st.selected_tool = tool
    st.selected_off = None
    st.d_offset = off if tool else None
    st.spindle = 5 if st.spindle is not None else None
    st.forget_position(xy=False, z=True)


def work_offset(ex, blk, n):
    st = ex.state
    if n == 0:
        ex.warn(blk, "E0 (cancel the fixture offset): LinuxCNC has no coordinate system without "
                "an offset; the work offset is left as it is")
        return
    cancel_crc(ex, blk, "the work offset change")
    if n in E.WORK_OFFSETS:
        code = E.WORK_OFFSETS[n]
    elif 10 <= n <= 14:
        vals = ex.options.extra_offsets.get(n)
        if vals is None:
            raise TranslationError(
                "E%d: LinuxCNC has 9 work offsets (G54..G59.3 = E1..E9); give E%d's values with "
                "the --offset option (it is then loaded into G59.3)" % (n, n))
        x, y, z = (list(vals) + [0.0, 0.0, 0.0])[:3]
        if st.units != ex.options.units:
            scale = 25.4 if st.units == "mm" else (1.0 / 25.4)
            x, y, z = x * scale, y * scale, z * scale
        ex.emit("G10 L2 P9 X%s Y%s Z%s" % (fmt(x, st.units), fmt(y, st.units), fmt(z, st.units)))
        ex.warn(blk, "E%d is loaded into G59.3 (overwrites E9 for the rest of the program)" % n,
                once=("extra_offset", n))
        code = "G59.3"
    else:
        raise TranslationError("E%d: work offset must be 1-14" % n)
    ex.emit(code)
    st.work_offset = n
    st.forget_position()


def need_feed(ex, p):
    st = ex.state
    if "feed" in p:
        st.feed = p["feed"]
    if st.feed is None or st.feed <= 0:
        raise TranslationError("no feed rate: program F before the first cutting move")
    return st.feed


def feed_word(ex):
    st = ex.state
    if st.out_feed is None or abs(st.out_feed - st.feed) > 1e-9:
        st.out_feed = st.feed
        return " F%s" % fmt(st.feed, st.units)
    return ""


def note_motion(ex, blk):
    if ex.state.tool is None and not ex.state.moved_without_tool:
        ex.state.moved_without_tool = True
        ex.warn(blk, "motion before any tool was selected: no tool length offset is active "
                "(the preamble has G49)")


def need_tool(ex, blk, what):
    """Frame/circle/cavity subroutines read the tool diameter (#5410) of the active tool."""
    st = ex.state
    if not st.tool:
        ex.warn(blk, "%s before any tool was selected (T, M6): the subroutine takes the tool "
                "diameter from the tool in the spindle" % what, once=("no_tool_dia",))


def target(ex, p):
    """Programmed target [x, y, z] (omitted axes from the current position) + given flags."""
    st = ex.state
    t = list(st.prog)
    given = [False, False, False]
    for i, a in enumerate(_AXES):
        if a in p:
            t[i] = p[a]
            given[i] = True
    return t, given


def settle_rapid(ex, blk, t, given):
    """Given flags for a rapid that must also bring the stale axes (State.stale_axes) to the
    programmed position: at the start of a stepped Repeat pass the tool is one step away from
    it, and an axis the block omits would otherwise stay where the last pass left it."""
    st = ex.state
    stale = st.stale_axes()
    g = list(given)
    for i in range(3):
        if stale[i] and not g[i]:
            g[i] = True
            t[i] = st.prog[i]
    if g != list(given):
        ex.warn(blk, "Repeat step: the pass starts one step from where the last pass left the "
                "tool; this rapid also takes %s there"
                % "".join("XYZ"[i] for i in range(3) if g[i] and not given[i]),
                once=("rep_settle", blk.index))
    return g


def settle_feed(ex, blk, moved=(False, False, False)):
    """Before a cutting move: if the tool is not at the programmed position (the start of a
    stepped Repeat pass), feed it there in a straight line first, so the programmed move keeps
    its shape and is only shifted by the step. moved: axes the move itself writes from the
    start of the move to its end (a Linear Mill's given axes), which need no extra move."""
    st = ex.state
    stale = st.stale_axes()
    keep = list(moved)
    mix = st.xform().mixes_xy
    if mix and (keep[0] or keep[1]):
        keep[0] = keep[1] = True   # a rotated move writes X and Y together
    g = [stale[i] and not keep[i] for i in range(3)]
    if not any(g):
        return
    lo = st.logical_out()
    if mix and (g[0] or g[1]):
        g[0] = g[1] = True
    ex.warn(blk, "Repeat step: the pass starts one step from where the last pass left the "
            "tool; a straight feed move to the stepped start is added",
            once=("rep_settle", blk.index))
    note_motion(ex, blk)
    ex.emit("G1%s%s" % (axis_words(ex, lo, g), feed_word(ex)))
    for i in range(3):
        if g[i]:
            st.out[i] = lo[i]


def to_out(ex, t, given):
    """Transform a programmed point. Returns (out [x,y,z] or None per axis, given_out)."""
    xf = ex.state.xform()
    out = [None, None, None]
    g = list(given)
    if given[0] or given[1]:
        if xf.mixes_xy:
            if t[0] is None or t[1] is None:
                raise TranslationError("rotation is active and the current %s position is "
                                       "unknown: program both X and Y"
                                       % ("X" if t[0] is None else "Y"))
            out[0], out[1] = xf.apply_xy(t[0], t[1])
            g[0] = g[1] = True
        else:
            if given[0]:
                out[0] = xf.a * t[0] + xf.tx
            if given[1]:
                out[1] = xf.d * t[1] + xf.ty
    if given[2]:
        out[2] = xf.apply_z(t[2])
    return out, g


def axis_words(ex, out, g, axes=(0, 1, 2)):
    u = ex.state.units
    return "".join(" %s%s" % ("XYZ"[i], fmt(out[i], u)) for i in axes if g[i])


def commit(ex, t, given, out, g):
    st = ex.state
    if given[0] or given[1] or g[0] or g[1]:
        st.bc_center = None
    for i in range(3):
        if given[i]:
            st.prog[i] = t[i]
        if g[i]:
            st.out[i] = out[i]
            if not given[i]:
                st.prog[i] = t[i]


def xy_point(ex, x, y, what):
    """Transform a programmed XY point that must be fully known."""
    if x is None or y is None:
        raise TranslationError("%s: %s position unknown" % (what, "X" if x is None else "Y"))
    return ex.state.xform().apply_xy(x, y)


def require(p, name, what):
    if name not in p:
        raise TranslationError("%s is missing" % what)
    return p[name]


def call_sub(ex, blk, name, vals):
    """o<name> call [..] with the parameters in subroutines.md order. A str value is passed as
    a G-code expression (e.g. "#5410-0.01")."""
    st = ex.state
    order = SUB_PARAMS[name]
    missing = [k for k in order if k not in vals]
    if missing:  # pragma: no cover - a bug in this file, not in the program
        raise TranslationError("internal: %s call misses %s" % (name, ", ".join(missing)))
    cancel_crc(ex, blk, "a %s call" % name)
    note_motion(ex, blk)
    args = " ".join("[%s]" % (vals[k] if isinstance(vals[k], str) else fmt(vals[k], st.units))
                    for k in order)
    ex.emit("o<%s> call %s" % (name, args))
    st.out_feed = None   # the subroutine may have changed F


def cutting_dir(ex, ccw, outside, xf):
    """dp_* dir: 0 climb (CCW inside / CW outside), 1 conventional (CW inside / CCW outside).

    Explicit D1 (ccw=True) / D0 (ccw=False) controls geometric cut direction (inverted only under
    coordinate mirroring); an M4 spindle flips only the guessed direction when D is omitted.
    """
    if ccw is None:
        return 1 if ex.state.spindle == 4 else 0
    if xf.mirrored:
        ccw = not ccw
    climb = ccw != outside
    return 0 if climb else 1


def z_len(xf, v):
    """A Z distance (peck, step) through the transform's Z scale."""
    return v * abs(xf.sz)


def rel_move(ex, blk, deltas, gcode, prefix="", safe_order=False):
    """A move given as deltas from a position that is not known: G91 ... then G90.

    deltas: {axis index: programmed delta}. The tracked position stays unknown for the axes
    whose start was unknown.
    """
    st = ex.state
    if any(i in deltas for i in (0, 1)):
        st.bc_center = None
    xf = st.xform()
    d = [deltas.get(i, 0.0) for i in range(3)]
    given = [i in deltas for i in range(3)]
    dx, dy = xf.apply_vec(d[0], d[1])
    od = [dx, dy, d[2] * xf.sz]
    g = list(given)
    if xf.mixes_xy and (given[0] or given[1]):
        g[0] = g[1] = True
    u = st.units
    note_motion(ex, blk)
    ex.warn(blk, "incremental move from an unknown position: written as a G91 move",
            once=("relmove",))

    def words(axes):
        return "".join(" %s%s" % ("XYZ"[i], fmt(od[i], u)) for i in axes if g[i])

    if prefix.startswith(("G41", "G42")):
        xy_zero = all(not g[i] or abs(od[i]) < 1e-12 for i in (0, 1))
        if xy_zero:
            if g[2] and abs(od[2]) >= 1e-12:
                feed = feed_word(ex) if gcode != "G0" else ""
                ex.emit("G91 %s%s%s" % (gcode, words((2,)), feed))
                ex.emit("G90")
                st.out[2] = None if st.out[2] is None else st.out[2] + od[2]
            ex.emit(prefix.strip())
            ex.warn(blk, "zero-XY move that turns compensation on: %s alone; the next XY move is "
                    "LinuxCNC's entry move (it must be longer than the tool radius)" % prefix.strip())
            st.resync()
            return
    feed = feed_word(ex) if gcode != "G0" else ""
    if safe_order and (g[0] or g[1]) and g[2]:
        if od[2] > 0:
            lines = [words((2,)), words((0, 1))]
        else:
            lines = [words((0, 1)), words((2,))]
        ex.emit("G91 %s%s%s" % (prefix, gcode, lines[0]))
        ex.emit("%s%s" % (gcode, lines[1]))
    else:
        ex.emit("G91 %s%s%s%s" % (prefix, gcode, words((0, 1, 2)), feed))
    ex.emit("G90")
    for i in range(3):
        if g[i]:
            st.out[i] = None if st.out[i] is None else st.out[i] + od[i]
    st.resync()


def rel_deltas(p):
    """Deltas of a block with an incremental word from an unknown position: every axis given
    must then be incremental (LinuxCNC cannot mix G90 and G91 in one move)."""
    st_rel = sorted(p.rel)
    deltas = {}
    for i, a in enumerate(_AXES):
        if a not in p:
            continue
        w = p.words[a]
        if not w.slash:
            raise TranslationError("%s is absolute but %s is incremental from an unknown "
                                   "position: one move cannot mix them"
                                   % (w, p.words[st_rel[0]]))
        deltas[i] = w.value
    return deltas


# ---------------------------------------------------------------------------------------------
# events

def clear_eia_cycle(st):
    """Clear modal EIA canned cycle state when entering conversational motion."""
    st.eia_cycle = None
    st.eia_init_z = None


def position(ex, blk, p):
    st = ex.state
    clear_eia_cycle(st)
    if blk.event_slash:
        ex.warn(blk, "(%s/): a slash after the event code has no known meaning "
                "(\"incremental positioning\"?): treated as (%s)" % (blk.event, blk.event),
                once=("evslash",))
    if "feed" in p:
        if p["feed"] < 0:
            raise TranslationError("feed must be >= 0")
        st.feed = p["feed"]
    if "cycle" in p:
        g = as_int(p, "cycle", "cycle G")
        if g not in E.CYCLES:
            raise TranslationError("cycle G%d does not exist (0-8)" % g)
        if g == 6:
            load_position(ex, blk, p)
            return
        if g == 0:
            st.cycle = Cycle()
        else:
            if g != st.cycle.cyc:
                st.cycle.dwell = 0.0
                st.cycle.peck = 0.0
                st.cycle.brk = 0
                st.cycle.pclr = None
            st.cycle.cyc = g
    cyc = st.cycle
    cycle_words = [n for n in ("r1", "r2", "dwell", "peck", "pclr") if n in p]
    if cyc.cyc == 0:
        if cycle_words:
            ex.warn(blk, "no cycle active: %s ignored"
                    % ", ".join(str(p.words[n]) for n in cycle_words))
        p.rel = {a for a in p.rel if a in ("x", "y", "z")}
        if p.rel:
            rel_move(ex, blk, rel_deltas(p), "G0", safe_order=E.POSITION_SAFE_Z_ORDER)
            return
        t, given = target(ex, p)
        if not any(given):
            return
        rapid(ex, blk, t, settle_rapid(ex, blk, t, given))
        return
    # a cycle is active: Z is the hole bottom, X/Y the hole position
    no_rel(p)
    if "z" in p:
        cyc.z = p["z"]
    if "r1" in p:
        cyc.r1 = p["r1"]
    if "r2" in p:
        cyc.r2 = p["r2"]
    if "dwell" in p:
        cyc.dwell = p["dwell"]
    if "peck" in p:
        cyc.peck = p["peck"]
        cyc.brk = 1 if "peck" in p.flags else 0
    if "pclr" in p:
        cyc.pclr = p["pclr"]
    if not ("x" in p or "y" in p or "z" in p):
        return   # only cycle words: they apply to the next hole
    x = p["x"] if "x" in p else st.prog[0]
    y = p["y"] if "y" in p else st.prog[1]
    hole(ex, blk, x, y)


def load_position(ex, blk, p):
    """Position G6: the given axes take these values where the tool stands (EIA G92)."""
    extra = [str(p.words[n]) for n in ("r1", "r2", "dwell", "peck", "pclr") if n in p]
    if extra:
        ex.warn(blk, "G6 (load position): %s ignored" % ", ".join(extra))
    p.rel.discard("r1")
    p.rel.discard("r2")
    no_rel(p)
    t, given = target(ex, p)
    if not any(given):
        raise TranslationError("G6 (load position) needs X, Y or Z")
    out, g = to_out(ex, t, given)
    cancel_crc(ex, blk, "G92 (load position)")
    ex.emit("G92" + axis_words(ex, out, g))
    ex.warn(blk, "G6 (load position) written as G92: LinuxCNC keeps the G92 offset until "
            "M2/M30 or G92.1", once=("g92",))
    commit(ex, t, given, out, g)


def _cycle_values(ex, blk, cyc_no, z, r1, r2, feed, dwell, peck, brk, pclr, xf):
    st = ex.state
    if z is None:
        raise TranslationError("cycle G%d: no hole bottom Z programmed" % cyc_no)
    if r1 is None:
        raise TranslationError("cycle G%d: no 1st reference plane W programmed" % cyc_no)
    if r2 is None:
        r2 = r1
    if feed is None or feed <= 0:
        raise TranslationError("cycle G%d: no feed F programmed" % cyc_no)
    if cyc_no == 3 and not peck:
        ex.warn(blk, "peck cycle G3 without a peck depth K: drilled in one pass",
                once=("nopeck",))
    if cyc_no in (4, 7, 8):
        if st.spindle == 4:
            ex.warn(blk, "cycle G%d expects the spindle running M3 (it is M4)" % cyc_no)
        elif st.spindle != 3:
            ex.warn(blk, "cycle G%d expects the spindle running M3 (spindle is off)" % cyc_no,
                    once=("spindle_off_cyc", cyc_no))
    if cyc_no == 8 and not st.rpm:
        ex.warn(blk, "rigid tap G8 with no spindle speed S programmed: pitch = F / rpm "
                "needs S", once=("rigid_rpm",))
    if pclr is None:
        pclr = E.PECK_CLEARANCE[st.units]
    z_out = xf.apply_z(z)
    r1_out = xf.apply_z(r1)
    if z_out >= r1_out:
        raise TranslationError("cycle G%d: hole bottom Z must be below 1st reference plane W" % cyc_no)
    dwell_v = dwell or 0.0
    if dwell_v < 0:
        raise TranslationError("cycle G%d: dwell must be >= 0" % cyc_no)
    peck_v = peck or 0.0
    if cyc_no == 3:
        if peck_v < 0:
            raise TranslationError("cycle G3: peck depth K must be >= 0")
        if pclr < 0:
            raise TranslationError("cycle G3: peck clearance Q must be >= 0")
    dp_cyc = E.CYCLES[cyc_no][1]
    if dp_cyc is None:   # pragma: no cover - G6 never gets here
        raise TranslationError("cycle G%d is not a hole cycle" % cyc_no)
    return {
        "z": z_out, "r1": r1_out, "r2": xf.apply_z(r2),
        "cyc": dp_cyc, "f": feed, "dwell": dwell_v,
        "peck": z_len(xf, peck_v), "pclr": z_len(xf, pclr), "brk": brk, "pitch": 0.0,
    }


def hole(ex, blk, x, y, cyc=None):
    st = ex.state
    cyc = cyc or st.cycle
    xf = st.xform()
    xo, yo = xy_point(ex, x, y, "hole")
    vals = _cycle_values(ex, blk, cyc.cyc, cyc.z, cyc.r1, cyc.r2, st.feed, cyc.dwell, cyc.peck,
                         cyc.brk, cyc.pclr, xf)
    vals.update(x=xo, y=yo)
    call_sub(ex, blk, "dp_hole", vals)
    st.out = [xo, yo, max(vals["r1"], vals["r2"])]
    st.prog = [x, y, None]
    st.prog[2] = xf.inverse().apply_z(st.out[2])


def next_oword(ex):
    """A fresh number for an O-word control block in the main program (o9001, o9002, ...)."""
    n = getattr(ex, "_oword_n", 0) + 1
    ex._oword_n = n
    return 9000 + n


def safe_rapid_unknown_z(ex, out, g):
    """An XY + Z rapid when the translator does not know the current Z (program start, after a
    tool change, a length offset or a work offset change). The control raises Z first and
    lowers it last, so LinuxCNC picks the order when it runs, from #5422: the current Z in the
    active coordinate system with all offsets, in program units. One diagonal G0 here would
    drag the cutter through the part when it starts below the target Z."""
    n = next_oword(ex)
    zw = axis_words(ex, out, g, (2,))
    xyw = axis_words(ex, out, g, (0, 1))
    ex.emit("o%d if [#5422 LT %s]" % (n, zw.strip()[1:]))
    ex.emit("G0" + zw)
    ex.emit("G0" + xyw)
    ex.emit("o%d else" % n)
    ex.emit("G0" + xyw)
    ex.emit("G0" + zw)
    ex.emit("o%d endif" % n)


def rapid(ex, blk, t, given, safe_order=None):
    st = ex.state
    out, g = to_out(ex, t, given)
    note_motion(ex, blk)
    if safe_order is None:
        safe_order = E.POSITION_SAFE_Z_ORDER
    xy = g[0] or g[1]
    if xy and g[2] and safe_order and st.out[2] is not None:
        cur = st.out[2]
        if out[2] > cur + 1e-9:
            ex.emit("G0" + axis_words(ex, out, g, (2,)))
            ex.emit("G0" + axis_words(ex, out, g, (0, 1)))
        else:
            ex.emit("G0" + axis_words(ex, out, g, (0, 1)))
            ex.emit("G0" + axis_words(ex, out, g, (2,)))
    elif xy and g[2] and safe_order:
        safe_rapid_unknown_z(ex, out, g)
    else:
        ex.emit("G0" + axis_words(ex, out, g))
    commit(ex, t, given, out, g)


def plane_gcode(xf, plane: int) -> str:
    """Return RS274NGC G17/G18/G19 for ConvoMill plane P0/P1/P2 under active transform."""
    if plane == 0:
        return "G17"
    n = (1.0, 0.0, 0.0) if plane == 1 else (0.0, 1.0, 0.0)
    nx, ny = xf.apply_vec(n[0], n[1])
    comps = [nx, ny, 0.0]
    big = [i for i in range(3) if abs(comps[i]) > 1e-9]
    if len(big) == 1:
        return {2: "G17", 1: "G18", 0: "G19"}[big[0]]
    return {0: "G17", 1: "G19", 2: "G18"}[plane]


def _plane(ex, blk, p):
    st = ex.state
    if "plane" in p:
        pl = as_int(p, "plane", "plane P")
        if pl not in (0, 1, 2):
            raise TranslationError("plane P%d does not exist (0 XY, 1 YZ, 2 ZX)" % pl)
        st.plane = pl
    return st.plane


def linear(ex, blk, p):
    st = ex.state
    clear_eia_cycle(st)
    plane = _plane(ex, blk, p)
    if "feed" in p:
        if p["feed"] < 0:
            raise TranslationError("feed must be >= 0")
        st.feed = p["feed"]
    prefix = ""
    if "crc" in p:
        crc = as_int(p, "crc", "C")
        if crc not in (0, 1, 2):
            raise TranslationError("C%d: cutter compensation is C0 off, C1 left, C2 right" % crc)
        if crc and plane != 0:
            raise TranslationError("cutter compensation needs the XY plane (P0)")
        prefix = crc_prefix(ex, blk, crc)
    elif st.crc and plane != 0:
        raise TranslationError("cutter compensation needs the XY plane (P0)")
    gplane = plane_gcode(st.xform(), plane)
    need_plane_emit = (gplane != st.out_plane)
    defer_plane = need_plane_emit and prefix == "G40 "
    if need_plane_emit and not defer_plane:
        ex.emit(gplane)
        st.out_plane = gplane
    if p.rel:
        need_feed(ex, p)
        rel_move(ex, blk, rel_deltas(p), "G1", prefix)
        if defer_plane:
            ex.emit(gplane)
            st.out_plane = gplane
        return
    t, given = target(ex, p)
    if not any(given):
        if prefix:
            ex.emit(prefix.strip())
        if defer_plane:
            ex.emit(gplane)
            st.out_plane = gplane
        return
    need_feed(ex, p)
    settle_feed(ex, blk, given)
    out, g = to_out(ex, t, given)
    if prefix.startswith(("G41", "G42")):
        xy_zero = all(
            not g[i] or (st.out[i] is not None and abs(out[i] - st.out[i]) < 1e-9)
            for i in (0, 1)
        )
        if xy_zero:
            z_moves = g[2] and (st.out[2] is None or abs(out[2] - st.out[2]) >= 1e-9)
            if z_moves:
                note_motion(ex, blk)
                ex.emit("G1%s%s" % (axis_words(ex, out, (False, False, True)), feed_word(ex)))
            # the Tree procedure / Z-only plunge: emit G41/G42 alone before the next XY entry move
            ex.emit(prefix.strip())
            ex.warn(blk, "zero-XY move that turns compensation on: %s alone; the next XY move is "
                    "LinuxCNC's entry move (it must be longer than the tool radius)" % prefix.strip())
            commit(ex, t, given, out, g)
            if defer_plane:
                ex.emit(gplane)
                st.out_plane = gplane
            return
    note_motion(ex, blk)
    ex.emit("%sG1%s%s" % (prefix, axis_words(ex, out, g), feed_word(ex)))
    commit(ex, t, given, out, g)
    if defer_plane:
        ex.emit(gplane)
        st.out_plane = gplane


def crc_prefix(ex, blk, crc):
    """G41/G42/G40 words for a move that changes compensation (state updated)."""
    st = ex.state
    if crc == st.crc:
        return ""
    if crc == 0:
        st.crc = 0
        return "G40 "
    if st.crc:
        ex.emit("G40")   # LinuxCNC cannot switch sides while compensation is on
    if st.out_plane != "G17":
        ex.emit("G17")
        st.out_plane = "G17"
    d = st.d_offset if st.d_offset is not None else st.tool
    eff_crc = (3 - crc) if st.xform().mirrored else crc
    code = "G41" if eff_crc == 1 else "G42"
    if d is not None and (d > 0 or st.d_offset == 0):
        pre = "%s D%d " % (code, d)
    else:
        pre = "%s " % code
        ex.warn(blk, "cutter compensation with no tool selected: LinuxCNC uses the tool in "
                "the spindle")
    st.crc = crc
    return pre


def arc(ex, blk, p):
    st = ex.state
    clear_eia_cycle(st)
    plane = _plane(ex, blk, p)
    if "dir" in p:
        d = as_int(p, "dir", "direction D")
        if d not in (0, 1):
            raise TranslationError("D%d: arc direction is D0 (CW) or D1 (CCW)" % d)
        st.arc_dir = d
    if st.arc_dir is None:
        raise TranslationError("arc direction D (D0 CW, D1 CCW) is missing")
    g40_after = False
    if "crc" in p:
        crc = as_int(p, "crc", "C")
        if crc not in (0, 1, 2):
            raise TranslationError("C%d: cutter compensation is C0 off, C1 left, C2 right" % crc)
        if crc and crc != st.crc:
            raise TranslationError("C%d on an Arc Mill: LinuxCNC turns cutter compensation on "
                                   "only with a straight move; use a Linear Mill" % crc)
        g40_after = crc == 0 and st.crc != 0
    need_feed(ex, p)
    if "a_start" in p or "a_end" in p:
        if "rad" in p:
            raise TranslationError("Arc Mill: give either angles A/B or radius R, not both")
        _angle_arc(ex, blk, p, plane)
    elif "rad" in p:
        need = {0: ("i", "j"), 1: ("j", "k"), 2: ("i", "k")}[plane]
        if any(n in p for n in need):
            raise TranslationError("Arc Mill: give either radius R or centre %s, not both"
                                   % "/".join(c.upper() for c in need))
        rad = p["rad"]
        if abs(rad) <= EPS:
            raise TranslationError("Arc Mill radius R must not be 0")
        in_plane_names = {0: ("x", "y"), 1: ("y", "z"), 2: ("x", "z")}[plane]
        if not any(n in p for n in in_plane_names):
            raise TranslationError("Arc Mill with radius R needs the end point (%s)"
                                   % "/".join(c.upper() for c in in_plane_names))
        t, given = target(ex, p)
        emit_arc(ex, blk, plane, st.arc_dir == 0, t, given, radius=rad)
    else:
        t, given = target(ex, p)
        need = {0: ("i", "j"), 1: ("j", "k"), 2: ("i", "k")}[plane]
        for n in need:
            if n not in p:
                raise TranslationError("arc in the %s plane (P%d) needs %s (absolute centre)"
                                       % (_PLANE_NAMES[plane], plane,
                                          " and ".join(c.upper() for c in need)))
        centre = list(t)
        for i, n in enumerate("ijk"):
            if n in p:
                centre[i] = p[n]
        emit_arc(ex, blk, plane, st.arc_dir == 0, t, given, centre=centre)
    if g40_after:
        ex.emit("G40")
        st.crc = 0
        ex.warn(blk, "C0 on an Arc Mill: compensation is turned off after the arc (G40); the "
                "next move is the exit move")


def _angle_arc(ex, blk, p, plane):
    """Arc Mill by angles: centre I J, start angle A, end angle B [real letters; the angle
    convention is a guess: degrees CCW from +X, the arc runs from A to B in direction D,
    |B - A| >= 360 makes full turns]."""
    st = ex.state
    if plane != 0:
        raise TranslationError("an Arc Mill with angles A/B is translated in the XY plane (P0) "
                               "only")
    if "x" in p or "y" in p:
        raise TranslationError("Arc Mill: give the end point either as X Y or as angles A B, "
                               "not both")
    if "a_end" not in p:
        raise TranslationError("Arc Mill with a start angle A needs the end angle B")
    for n in ("i", "j"):
        if n not in p:
            raise TranslationError("Arc Mill with angles needs the centre I and J")
    ex.warn(blk, "Arc Mill angles A/B: read as degrees CCW from +X, the arc running from A to "
            "B in direction D [guess, research-notes open question 15]", once=("arc_ab",))
    x0, y0 = st.prog[0], st.prog[1]
    if x0 is None or y0 is None:
        raise TranslationError("Arc Mill with angles starts at the tool position, which is "
                               "unknown")
    ci, cj = p["i"], p["j"]
    r = math.hypot(x0 - ci, y0 - cj)
    tiny = 1e-4 if st.units == "inch" else 2.5e-3
    if r < tiny:
        raise TranslationError("Arc Mill with angles: the tool is on the centre (radius 0)")
    at = math.degrees(math.atan2(y0 - cj, x0 - ci))
    a = p.get("a_start", at)
    if "a_start" in p:
        off = abs(norm_deg(at - a))
        if off * math.pi / 180.0 * r > (0.001 if st.units == "inch" else 0.025):
            raise TranslationError("Arc Mill: the tool is at %s deg on the circle, not at the "
                                   "start angle A%s" % (fmt(at, "inch"), p.words["a_start"].text))
    b = p["a_end"]
    if "a_start" not in p:
        mod_at = at % 360.0
        a = mod_at if b >= 0 else (mod_at - 360.0 if mod_at > 0 else 0.0)
    cw = st.arc_dir == 0
    base_sweep = ((a - b) % 360.0) if cw else ((b - a) % 360.0)
    if base_sweep < 1e-9:
        base_sweep = 360.0
    signed_sweep = (a - b) if cw else (b - a)
    if signed_sweep > 1e-9:
        extra = max(0, int(round((signed_sweep - base_sweep) / 360.0)))
    elif abs(base_sweep - 360.0) < 1e-9 and abs(b - a) > 360.0 + 1e-9:
        extra = max(0, int(round(abs(b - a) / 360.0)) - 1)
        if signed_sweep < -360.0 - 1e-9:
            ex.warn(blk, "Arc Mill: angle sweep B-A opposes D%d direction; emitted %d full turns" % (st.arc_dir, 1 + extra))
    else:
        extra = 0
        if abs(b - a) > 360.0 + 1e-9:
            ex.warn(blk, "Arc Mill: angle sweep B-A opposes D%d direction; emitted single turn to end angle" % st.arc_dir)
    rb = math.radians(b)
    t, given = target(ex, p)
    t[0], t[1] = ci + r * math.cos(rb), cj + r * math.sin(rb)
    given[0] = given[1] = True
    centre = [ci, cj, t[2]]
    emit_arc(ex, blk, 0, cw, t, given, centre=centre, turns=1 + extra)


def emit_arc(ex, blk, plane, cw, t, given, centre=None, radius=None, turns=1):
    """Arc in ConvoMill plane 0 XY / 1 YZ / 2 ZX, transformed; centre or radius form.

    Centres are written incremental (I J K = centre - start) under the preamble's G91.1,
    which the linuxcnc/subroutines/ subroutines rely on."""
    st = ex.state
    xf = st.xform()
    in_plane = {0: (0, 1), 1: (1, 2), 2: (0, 2)}[plane]
    # a stepped Repeat pass: to the arc's programmed start first (the centre is relative to it)
    settle_feed(ex, blk, [given[i] and i not in in_plane for i in range(3)])
    for i in in_plane:
        if t[i] is None:
            raise TranslationError("arc end point: %s position unknown" % "XYZ"[i])
    if plane != 0 and abs(xf.scale - abs(xf.sz)) > 1e-9:
        raise TranslationError("an arc in the %s plane requires equal XY and Z scale"
                               % _PLANE_NAMES[plane])
    # plane normal after the transform
    n = {0: (0.0, 0.0, 1.0), 1: (1.0, 0.0, 0.0), 2: (0.0, 1.0, 0.0)}[plane]
    nx, ny = xf.apply_vec(n[0], n[1])
    nz = n[2] * xf.sz
    comps = [nx, ny, nz]
    big = [i for i in range(3) if abs(comps[i]) > 1e-9]
    if len(big) != 1:
        raise TranslationError("an arc in the %s plane cannot be rotated by an angle that is not "
                               "a multiple of 90 degrees" % _PLANE_NAMES[plane])
    axis = big[0]
    gplane = {2: "G17", 1: "G18", 0: "G19"}[axis]
    det3 = xf.det * xf.sz
    sense = (-1 if cw else 1) * (1 if det3 > 0 else -1) * (1 if comps[axis] > 0 else -1)
    gcode = "G2" if sense < 0 else "G3"
    # end point: in-plane coordinates always, the third one only when programmed
    eg = [i in in_plane or given[i] for i in range(3)]
    if xf.mixes_xy and (t[0] is None or t[1] is None) and (eg[0] or eg[1]):
        raise TranslationError("rotation is active and the current %s position is unknown"
                               % ("X" if t[0] is None else "Y"))
    out = [None, None, None]
    if eg[0] or eg[1]:
        if xf.mixes_xy:
            out[0], out[1] = xf.apply_xy(t[0], t[1])
            eg[0] = eg[1] = True
        else:
            if eg[0]:
                out[0] = xf.a * t[0] + xf.tx
            if eg[1]:
                out[1] = xf.d * t[1] + xf.ty
    if eg[2]:
        if t[2] is None:
            raise TranslationError("arc end point: Z position unknown")
        out[2] = xf.apply_z(t[2])
    out_in_plane = {"G17": (0, 1), "G18": (0, 2), "G19": (1, 2)}[gplane]
    for i in out_in_plane:
        if out[i] is None:
            raise TranslationError("arc end point: %s position unknown" % "XYZ"[i])
    if st.crc and gplane != "G17":
        raise TranslationError("cutter compensation is on: arcs must be in the XY plane")
    words = axis_words(ex, out, eg)
    u = st.units
    pre = ""
    if gplane != st.out_plane:
        pre += gplane + " "
        st.out_plane = gplane
    if centre is not None:
        c = list(centre)
        for i in range(3):
            if c[i] is None:
                c[i] = t[i]
        co = [None, None, None]
        if xf.mixes_xy:
            if c[0] is None or c[1] is None:
                raise TranslationError("arc centre: position unknown")
            co[0], co[1] = xf.apply_xy(c[0], c[1])
        else:
            co[0] = None if c[0] is None else xf.a * c[0] + xf.tx
            co[1] = None if c[1] is None else xf.d * c[1] + xf.ty
        co[2] = None if c[2] is None else xf.apply_z(c[2])
        _check_radius(ex, blk, out, co, out_in_plane, full=turns > 1)
        names = {0: "I", 1: "J", 2: "K"}
        words += "".join(" %s%s" % (names[i], fmt(co[i] - st.out[i], u)) for i in out_in_plane)
    else:
        words += " R%s" % fmt(radius * xf.scale, u)
    if turns > 1:
        words += " P%d" % turns
    note_motion(ex, blk)
    ex.emit("%s%s%s%s" % (pre, gcode, words, feed_word(ex)))
    # position: the end point
    for i in range(3):
        if eg[i]:
            st.out[i] = out[i]
            st.prog[i] = t[i]


def _check_radius(ex, blk, out, co, axes, full=False):
    st = ex.state
    start = st.out
    i, j = axes
    if co[i] is None or co[j] is None:
        raise TranslationError("arc centre: position unknown")
    if start[i] is None or start[j] is None:
        raise TranslationError("arc start: the %s position is unknown"
                               % ("XYZ"[i] if start[i] is None else "XYZ"[j]))
    r_end = math.hypot(out[i] - co[i], out[j] - co[j])
    tiny = 1e-4 if st.units == "inch" else 2.5e-3
    if r_end < tiny:
        raise TranslationError("arc radius is zero (end point = centre)")
    r_start = math.hypot(start[i] - co[i], start[j] - co[j])
    if r_start < tiny:
        raise TranslationError("arc radius is zero (start point = centre)")
    err = abs(r_start - r_end)
    big = 0.005 if st.units == "inch" else 0.127
    small = 0.0005 if st.units == "inch" else 0.0127
    if err > big or (err / max(r_start, r_end) > 0.001 and err > small):
        raise TranslationError(
            "arc start and end are not on one circle: radius %s at the start, %s at the end "
            "(LinuxCNC would stop here; the original control shows FAULT 021 START RADIUS <> END RADIUS). "
            "The original control's arc centres I J K are absolute: a CAM post set to incremental centres "
            "gives this" % (fmt(r_start, st.units), fmt(r_end, st.units)))


def _mode_g(p, what):
    """Frame/Circle G word: G0 outline, G7 pocket. Returns True for a pocket."""
    if "mode" not in p:
        return False
    g = as_int(p, "mode", "G")
    if g not in (0, 7):
        raise TranslationError("%s takes G0 (outline) or G7 (pocket), not G%d" % (what, g))
    return g == 7


def _comp_type(p, pocket, what):
    """dp_frame/dp_circle type and the direction (True = CCW) from the ConvoMill C (side of the
    cutting direction) and D (D0 CW, D1 CCW) words: C1 left + CCW and C2 right + CW put the tool
    inside. D left out = D0 (clockwise) for C0, C1 and C2, whatever the spindle direction (M3 or
    M4). Checked on the real executive 001.I03.12 in the emulator (2026-12-13): circle C0/C1/C2 x
    D0/D1/blank and frame C0/C1 x D1/blank, path size and turning direction measured."""
    comp = as_int(p, "comp", "C") if "comp" in p else 0
    if comp not in (0, 1, 2):
        raise TranslationError("C%d: %s takes C0 (tool centre on the line), C1 (left) or C2 "
                               "(right)" % (comp, what))
    ccw = False                              # D blank = D0 (verified, see above)
    if "dir" in p:
        d = as_int(p, "dir", "direction D")
        if d not in (0, 1):
            raise TranslationError("D%d: direction is D0 (CW) or D1 (CCW)" % d)
        ccw = d == 1
    if comp == 0:
        if pocket:
            raise TranslationError("%s G7 (pocket) with C0 (tool centre on the line): ConvoMill "
                                   "error 033; program C1 or C2" % what)
        return 0, ccw
    inside = (comp == 1) == ccw
    if pocket:
        if not inside:
            raise TranslationError("%s G7 (pocket) with C%d D%d puts the tool outside"
                                   % (what, comp, 1 if ccw else 0))
        return 3, ccw
    return (1 if inside else 2), ccw


def _depths(p, what):
    """z, r1, r2 of a milling event; Z.../ counts from W (Z-.1/ with W-1 cuts at -1.1: checked on
    the real executive in the emulator, 2026-12-13)."""
    r1 = require(p, "r1", "%s 1st reference plane W" % what)
    z = require(p, "z", "%s depth Z" % what)
    if "z" in p.flags:
        z = r1 + z
    r2 = p.get("r2", r1)
    if z >= r1:
        raise TranslationError("%s depth Z%s is not below the reference plane W%s"
                               % (what, fmt(z, "inch"), fmt(r1, "inch")))
    return z, r1, r2


def _pocket_step(ex, p, s):
    """Pocket stepover J (max radial/spiral step; omitted -> 0 = subroutine default 0.6 x tool dia)."""
    if "overlap" not in p:
        return 0.0
    j = p["overlap"] * s
    if j < 0:
        raise TranslationError("pocket stepover J must be >= 0")
    return j


def frame(ex, blk, p):
    st = ex.state
    clear_eia_cycle(st)
    no_rel(p)
    pocket = _mode_g(p, "Frame Mill")
    xf = st.xform()
    w = require(p, "w", "Frame Mill width X")
    h = require(p, "h", "Frame Mill height Y")
    if abs(w) < EPS or abs(h) < EPS:
        raise TranslationError("Frame Mill width X and height Y must not be 0")
    x0, y0 = st.prog[0], st.prog[1]
    if x0 is None or y0 is None:
        raise TranslationError("Frame Mill starts at the tool position (the lower-left corner), "
                               "and the current %s position is unknown"
                               % ("X" if x0 is None else "Y"))
    ftype, ccw = _comp_type(p, pocket, "Frame Mill")
    feed = need_feed(ex, p)
    z, r1, r2 = _depths(p, "Frame Mill")
    cx, cy = xy_point(ex, x0 + w / 2.0, y0 + h / 2.0, "Frame Mill")
    s = xf.scale
    need_tool(ex, blk, "Frame Mill")
    if "overlap" in p and not pocket:
        ex.warn(blk, "J (pocket overlap) without G7 (pocket): ignored")
    fp = p.get("fp", 0.0)
    ff = p.get("ff", 0.0)
    peck = p.get("peck", 0.0)
    fin = p.get("fin", 0.0)
    if "cr" not in p:
        # the real executive refuses this block (checked in the emulator, 2026-12-13)
        ex.warn(blk, "Frame Mill without R: the real control stops here with fault 036 (FRAME OR "
                     "CIRCLE MILL: R NOT PROGRAMMED); R0 (sharp corners) is used")
    cr = p.get("cr", 0.0)
    if fp < 0 or ff < 0:
        raise TranslationError("Frame Mill plunge/finish feed (P/V) must be >= 0")
    if peck < 0 or fin < 0:
        raise TranslationError("Frame Mill peck/finish stock (K/L) must be >= 0")
    if cr < 0 or cr > min(abs(w), abs(h)) * 0.5 + 1e-6:
        raise TranslationError("Frame Mill corner radius R must be 0 to half the shorter side")
    vals = {
        "cx": cx, "cy": cy, "w": abs(w) * s, "h": abs(h) * s, "cr": cr * s,
        "z": xf.apply_z(z), "r1": xf.apply_z(r1), "r2": xf.apply_z(r2), "type": ftype,
        "dir": cutting_dir(ex, ccw, ftype == 2, xf), "f": feed, "fp": fp,
        "peck": z_len(xf, peck), "fin": fin * s, "ff": ff,
        "step": _pocket_step(ex, p, s) if pocket else 0.0,
        "rot": xf.map_angle(0.0), "crw": 0.0,
    }
    call_sub(ex, blk, "dp_frame", vals)
    # classic control Frame Mill returns to the entry XY at Z = max(r1, r2).
    st.out[2] = max(vals["r1"], vals["r2"])
    st.prog[2] = xf.inverse().apply_z(st.out[2])


def circle(ex, blk, p):
    st = ex.state
    clear_eia_cycle(st)
    no_rel(p)
    pocket = _mode_g(p, "Circle Mill")
    xf = st.xform()
    x = require(p, "x", "Circle Mill centre X")
    y = require(p, "y", "Circle Mill centre Y")
    rad = require(p, "rad", "Circle Mill radius R")
    if rad <= 0:
        raise TranslationError("Circle Mill radius R must be > 0")
    ctype, ccw = _comp_type(p, pocket, "Circle Mill")
    feed = need_feed(ex, p)
    z, r1, r2 = _depths(p, "Circle Mill")
    cx, cy = xy_point(ex, x, y, "Circle Mill")
    s = xf.scale
    need_tool(ex, blk, "Circle Mill")
    if "overlap" in p and not pocket:
        ex.warn(blk, "J (pocket overlap) without G7 (pocket): ignored")
    fp = p.get("fp", 0.0)
    ff = p.get("ff", 0.0)
    peck = p.get("peck", 0.0)
    fin = p.get("fin", 0.0)
    if fp < 0 or ff < 0:
        raise TranslationError("Circle Mill plunge/finish feed (P/V) must be >= 0")
    if peck < 0 or fin < 0:
        raise TranslationError("Circle Mill peck/finish stock (K/L) must be >= 0")
    vals = {
        "cx": cx, "cy": cy, "dia": 2.0 * rad * s, "z": xf.apply_z(z), "r1": xf.apply_z(r1),
        "r2": xf.apply_z(r2), "type": ctype, "dir": cutting_dir(ex, ccw, ctype == 2, xf),
        "f": feed, "fp": fp, "peck": z_len(xf, peck),
        "fin": fin * s, "ff": ff,
        "step": _pocket_step(ex, p, s) if pocket else 0.0, "helix": 0,
    }
    call_sub(ex, blk, "dp_circle", vals)
    # ConvoMill returns to the XY it had before the event [handoff]; dp_circle does the move.
    st.out[2] = max(vals["r1"], vals["r2"])
    st.prog[2] = xf.inverse().apply_z(st.out[2])


def split_holes(word):
    """Bolt Circle H<declared>.<processed> -> (declared, processed) [guess]: H16.16 = 16 and
    16, H8.3 = 3 of 8, H8 = all 8."""
    text = word.text.lstrip("+")
    if text.startswith("-"):
        raise TranslationError("Bolt Circle %s: the number of holes must be positive" % word)
    whole, _, frac = text.partition(".")
    declared = int(whole or "0")
    processed = int(frac) if frac.strip("0") else declared
    if declared < 1:
        raise TranslationError("Bolt Circle %s: no holes declared (ConvoMill error O50)" % word)
    if processed > declared:
        raise TranslationError("Bolt Circle %s: more holes processed (%d) than declared (%d) "
                               "(ConvoMill error O50)" % (word, processed, declared))
    return declared, processed


def bolt_circle(ex, blk, p):
    st = ex.state
    clear_eia_cycle(st)
    no_rel(p)
    cyc = st.cycle
    xf = st.xform()
    x = p["x"] if "x" in p else (st.bc_center[0] if st.bc_center is not None else st.prog[0])
    y = p["y"] if "y" in p else (st.bc_center[1] if st.bc_center is not None else st.prog[1])
    if x is None or y is None:
        raise TranslationError("Bolt Circle: the centre is the current position [guess], and the "
                               "current %s position is unknown" % ("X" if x is None else "Y"))
    st.bc_center = (x, y)
    rad = require(p, "rad", "Bolt Circle radius R")
    if rad <= 0:
        raise TranslationError("Bolt Circle radius R must be > 0")
    if "holes" not in p:
        raise TranslationError("Bolt Circle needs the number of holes H (ConvoMill error O50)")
    declared, n = split_holes(p.words["holes"])
    a0 = p.get("a0", 0.0)
    if "cycle" in p:
        g = as_int(p, "cycle", "cycle G")
        if g not in E.CYCLES or E.CYCLES[g][1] in (None, 0):
            raise TranslationError("Bolt Circle cycle G%d: use a hole cycle (G1-G5, G7, G8)" % g)
    elif cyc.cyc:
        g = cyc.cyc
    else:
        raise TranslationError("Bolt Circle needs a hole cycle G (no Position cycle is active)")
    if "feed" in p:
        if p["feed"] < 0:
            raise TranslationError("feed must be >= 0")
        st.feed = p["feed"]
    same_cyc = ("cycle" not in p) or (g == cyc.cyc)
    peck = p.get("peck", cyc.peck if same_cyc else 0.0)
    brk = (1 if "peck" in p.flags else 0) if "peck" in p else (cyc.brk if same_cyc else 0)
    dwell = p.get("dwell", cyc.dwell if same_cyc else 0.0)
    pclr = p.get("pclr", cyc.pclr if same_cyc else None)
    vals = _cycle_values(ex, blk, g, p.get("z", cyc.z), p.get("r1", cyc.r1),
                         p.get("r2", cyc.r2), st.feed, dwell, peck, brk,
                         pclr, xf)
    inc = 360.0 / declared

    cx, cy = xy_point(ex, x, y, "Bolt Circle")
    # Real classic control walks Bolt Circle holes clockwise by default; mirroring reverses direction.
    step_out = inc if xf.mirrored else -inc
    if n == 1 or (n == declared and abs(declared) > 0):
        span = 360.0 if step_out > 0 else -360.0
    else:
        span = step_out * (n - 1)
    bvals = dict(vals)
    bvals.update(cx=cx, cy=cy, rad=rad * xf.scale, a0=xf.map_angle(a0), n=n, span=span, skip=0)
    call_sub(ex, blk, "dp_bolt_circle", bvals)
    # Tool remains above the last hole on the classic control (no return-to-centre rapid).
    if abs(abs(span) - 360.0) < 1e-6:
        step_ang = span / n
    elif n > 1:
        step_ang = span / (n - 1)
    else:
        step_ang = 0.0
    last_ang = math.radians(bvals["a0"] + (n - 1) * step_ang)
    last_hx = cx + bvals["rad"] * math.cos(last_ang)
    last_hy = cy + bvals["rad"] * math.sin(last_ang)
    end_z = max(vals["r1"], vals["r2"])
    st.out = [last_hx, last_hy, end_z]
    px, py = xf.inverse().apply_xy(last_hx, last_hy)
    st.prog = [px, py, xf.inverse().apply_z(end_z)]


def repeat(ex, blk, p):
    st = ex.state
    first = _seq_ref(ex, blk, p, "first", "F")
    last = blk.index - 1
    if first > last:
        raise TranslationError("Repeat: F%s is not before this Repeat block"
                               % p.words["first"].text)
    if "times" not in p:
        raise TranslationError("Repeat needs the number of repetitions T")
    times = as_int(p, "times", "T")
    if times < 0:
        raise TranslationError("Repeat T must be 0 or more")
    extra = max(0, times - 1) if E.REPEAT_COUNT_INCLUDES_FIRST else times
    cart = any(n in p for n in ("dx", "dy", "dz"))
    polar = any(n in p for n in ("pplane", "pang", "pdist"))
    rot = "crot" in p
    if cart + polar + rot > 1:
        raise TranslationError("Repeat: give one kind of step: X/Y/Z, polar P/V/D or rotary C")
    if polar:
        pl = as_int(p, "pplane", "polar plane P") if "pplane" in p else 0
        if pl != 0:
            raise TranslationError("Repeat polar step in plane P%d is not translated (XY only)"
                                   % pl)
        if "pdist" not in p:
            raise TranslationError("Repeat polar step needs the distance D")
    if rot and not st.rot_center_set:
        ex.warn(blk, "Repeat C (rotary step) with no Rotate centre set: about X0 Y0 [guess]",
                once=("rep_rot_centre",))
    # Each pass runs in a frame shifted (rotated) k steps. The programmed position at the end
    # of one pass carries over unchanged into the next pass's frame, so everything that
    # starts from it (omitted axes, incremental values, Frame Mill's corner, a Bolt Circle or
    # cycle at the current position) moves by the step like the absolute coordinates do.
    # The tool is then one step from that position until a move takes it there (settle_rapid, settle_feed).
    carried = None
    for k in range(1, extra + 1):
        if cart:
            layer = Xform.shift(k * p.get("dx", 0.0), k * p.get("dy", 0.0), k * p.get("dz", 0.0))
        elif polar:
            a = math.radians(p.get("pang", 0.0))
            layer = Xform.shift(k * p["pdist"] * math.cos(a), k * p["pdist"] * math.sin(a))
        elif rot:
            layer = Xform.rotation(k * p["crot"], *st.rot_center)
        else:
            layer = Xform()
        st.inner.append(layer)
        if carried is not None:
            st.prog[:] = carried
        st.fill_unknown()
        try:
            ex.run_range(first, last, ("rep", k, blk))
        finally:
            carried = list(st.prog)
            st.inner.pop()
            st.resync()   # after the Repeat: the programmed position is where the tool is
        if st.crc != 0:
            ex.warn(blk, "Repeat body leaves cutter compensation active across passes", once=("rep_crc",))
        if st.ended:
            return


def subroutine(ex, blk, p):
    first = _seq_ref(ex, blk, p, "first", "F")
    last = _seq_ref(ex, blk, p, "last", "L")
    if first > last:
        raise TranslationError("Subroutine: first block F is after the last block L")
    if first <= blk.index <= last:
        raise TranslationError("Subroutine: blocks F..L include this call (endless recursion)")
    ex.run_range(first, last, ("sub", 0, blk))


def _seq_ref(ex, blk, p, name, letter):
    if name not in p:
        raise TranslationError("%s (block number) is missing" % letter)
    text = p.words[name].text
    idx = ex.program.find_seq(text)
    if idx is None:
        raise TranslationError("%s%s: no block N%s in the program" % (letter, text, text))
    if ex.program.seq_count(text) > 1:
        ex.warn(blk, "N%s occurs %d times: %s%s means the first one (line %d)"
                % (text, ex.program.seq_count(text), letter, text, ex.program.blocks[idx].line))
    return idx


def dwell(ex, blk, p):
    sec = require(p, "dwell", "dwell time L")
    if sec < 0:
        raise TranslationError("dwell time must be >= 0")
    ex.emit("G4 P%s" % fmt(sec, "inch"))


def mfunc(ex, blk, p):
    st = ex.state
    ms: list[int] = []
    for mw in blk.words:
        if mw.letter == "M":
            v = mw.value
            if abs(v - round(v)) > 1e-9:
                raise TranslationError("M must be a whole number, got %s" % mw)
            ms.append(int(round(v)))
    has_m6 = 6 in ms
    if "tool" in p:
        tool, off = split_tool(p.words["tool"])
        if has_m6 or tool != st.tool:
            if not has_m6 and not ex.options.single_t_code:
                ex.warn(blk, "T%d without M6 is translated as a tool change (T M6 G43)" % tool,
                        once=("t_without_m6",))
            tool_change(ex, blk, tool, off)
        else:
            if (off or None) != st.h_offset:
                set_length_offset(ex, off, blk)
            if "d" not in p:
                st.d_offset = off if tool else None
    elif has_m6:
        if st.selected_tool is None:
            raise TranslationError("M6 without a tool number T")
        tool_change(ex, blk, st.selected_tool, st.selected_off)
    if "offset" in p:
        work_offset(ex, blk, as_int(p, "offset", "E"))
    if "h" in p:
        h = as_int(p, "h", p.words["h"].letter)
        if (h or None) != st.h_offset:
            set_length_offset(ex, h, blk)
    if "d" in p:
        d_val = as_int(p, "d", "D")
        if d_val < 0:
            raise TranslationError("cutter diameter offset D must be >= 0")
        st.d_offset = d_val
    apply_header(ex, blk, p)
    parts = []
    if "rpm" in p:
        if p["rpm"] < 0:
            raise TranslationError("spindle speed must be >= 0")
        st.rpm = p["rpm"]
        parts.append("S%s" % fmt(st.rpm, "inch"))
    other_ms = [mc for mc in ms if mc != 6]
    run_ms = [mc for mc in other_ms if mc not in (0, 1, 2, 30)]
    end_ms = [mc for mc in other_ms if mc in (0, 1, 2, 30)]
    for mc in run_ms + end_ms:
        mcode(ex, blk, mc, parts)
        parts = []
    if parts:
        ex.emit(" ".join(parts))


def mcode(ex, blk, m, parts):
    st = ex.state
    code = E.M_CODES.get(m)
    if code is None:
        if parts:
            ex.emit(" ".join(parts))
        ex.emit("(M%d not translated)" % m)
        ex.warn(blk, "M%d has no LinuxCNC equivalent in the M code table: left out" % m)
        return
    if m in (3, 4, 5):
        st.spindle = m
    if m in (2, 30):
        cancel_crc(ex, blk, "the program end")
    parts.append(code)
    ex.emit(" ".join(parts))
    if m in (2, 30):
        st.ended = True


def text(ex, blk, p):
    s = blk.text.strip()
    if not s:
        return
    if len(s) > 16:
        ex.diag.note("text longer than the control's 16 characters", blk.line, blk.seq,
                     blk.index, once_key=("longtext", blk.index))
    if ex.options.text_msg:
        ex.emit("(MSG, %s)" % comment_text(s))
    else:
        ex.emit(plain_comment(s))


def eia(ex, blk, p):
    from .eia import eia_block
    eia_block(ex, blk)


def setup(ex, blk, p):
    st = ex.state
    cancel_crc(ex, blk, "the setup change")
    if "units" in p:
        u = as_int(p, "units", "units P")
        if u not in (0, 1):
            raise TranslationError("Set Up units P must be 0 (inch) or 1 (mm)")
        units = "mm" if u else "inch"
        if st.set_units(units):
            ex.emit("G21" if units == "mm" else "G20")
    if len(blk.words) == 0:
        st.setup_sx = 0.0
        st.setup_sy = 0.0
        st.setup_scale_xy = 1.0
        st.setup_scale_z = 1.0
        st.setup_mirx = False
        st.setup_miry = False
        ex.warn(blk, "empty (S) block resets part offset, scale and mirror (on a real "
                "classic control, explicitly program A0 B0 X1 Z1 I0 J0)", once=("empty_setup",))
    else:
        if "sx" in p:
            st.setup_sx = p["sx"]
        if "sy" in p:
            st.setup_sy = p["sy"]
        if "scale_xy" in p:
            if p["scale_xy"] <= 0:
                raise TranslationError("Set Up X scale must be > 0")
            st.setup_scale_xy = p["scale_xy"]
        if "scale_z" in p:
            if p["scale_z"] <= 0:
                raise TranslationError("Set Up Z scale must be > 0")
            st.setup_scale_z = p["scale_z"]
        if "mirx" in p:
            st.setup_mirx = as_int(p, "mirx", "mirror I") != 0
        if "miry" in p:
            st.setup_miry = as_int(p, "miry", "mirror J") != 0
    t = Xform.scaling(st.setup_scale_xy, st.setup_scale_z).then(
        Xform.mirror(st.setup_mirx, st.setup_miry)
    ).then(Xform.shift(st.setup_sx, st.setup_sy))
    st.setup = t
    st.resync()
    desc = []
    if abs(st.setup_sx) > EPS or abs(st.setup_sy) > EPS or "sx" in p or "sy" in p:
        desc.append("part offset X%s Y%s" % (fmt(st.setup_sx, st.units),
                                             fmt(st.setup_sy, st.units)))
    if st.setup_mirx or st.setup_miry:
        desc.append("mirror %s" % ("X and Y" if st.setup_mirx and st.setup_miry
                                   else "X" if st.setup_mirx else "Y"))
    if abs(st.setup_scale_xy - 1.0) > EPS or abs(st.setup_scale_z - 1.0) > EPS:
        if abs(st.setup_scale_xy - st.setup_scale_z) < EPS:
            desc.append("scale %s" % fmt(st.setup_scale_xy, "inch"))
        else:
            desc.append("scale X%s Z%s" % (fmt(st.setup_scale_xy, "inch"),
                                           fmt(st.setup_scale_z, "inch")))
    ex.emit("(set up: %s)" % (", ".join(desc) if desc else "no part offset, scale or mirror"))


def rotate(ex, blk, p):
    st = ex.state
    cancel_crc(ex, blk, "the rotation change")
    if "rplane" in p and as_int(p, "rplane", "plane P") != 0:
        raise TranslationError("Rotate in plane P%d is not translated (XY only)"
                               % as_int(p, "rplane", "plane P"))
    if "cx" in p or "cy" in p:
        st.rot_center = (p.get("cx", st.rot_center[0]), p.get("cy", st.rot_center[1]))
        st.rot_center_set = True
    elif not st.rot_center_set:
        ex.warn(blk, "Rotate without a centre X Y: about X0 Y0 [guess]", once=("rot_centre",))
    ang = p.get("angle", 0.0)
    if "angle" in p.flags:
        ang += st.rot_angle
    st.rot_angle = ang
    cx, cy = st.rot_center
    if abs(norm_deg(ang)) < 1e-12:
        st.rotate = Xform()
        st.resync()
        ex.emit("(rotation off)")
    else:
        st.rotate = Xform.rotation(ang, cx, cy)
        st.resync()
        ex.emit("(rotation %s deg about X%s Y%s)" % (fmt(ang, "inch"), fmt(cx, st.units),
                                                     fmt(cy, st.units)))


def cavity(ex, blk, p):
    st = ex.state
    clear_eia_cycle(st)
    no_rel(p)
    xf = st.xform()
    g = 8
    if "cv_g" in p:
        g = as_int(p, "cv_g", "G")
        if g not in (8, 9):
            raise TranslationError("Cavity Mill takes G8 (concave) or G9 (convex), not G%d" % g)
    is_legacy = any(k in p for k in ("x", "y", "ztop", "r2")) or (
        "type" in p and "rad" not in p and "depth" not in p
    )
    if is_legacy:
        if g == 9:
            raise TranslationError("Cavity Mill G9 (convex) is not supported for legacy X/Y/Z/T shapes")
        ctype = as_int(p, "type", "cavity type T") if "type" in p else None
        if ctype not in E.CAVITY_TYPES:
            raise TranslationError("Cavity Mill needs a shape T (0 linear, 1 hemisphere, 2 toroid)")
        kind = E.CAVITY_TYPES[ctype]
        feed = need_feed(ex, p)
        x = require(p, "x", "Cavity Mill centre X")
        y = require(p, "y", "Cavity Mill centre Y")
        ztop = require(p, "ztop", "Cavity Mill top surface Z")
        r2 = require(p, "r2", "Cavity Mill clearance W")
        dz = require(p, "dz", "Cavity Mill Z step K")
        if dz <= 0:
            raise TranslationError("Cavity Mill Z step K must be > 0")
        cx, cy = xy_point(ex, x, y, "Cavity Mill")
        s = xf.scale
        need_tool(ex, blk, "Cavity Mill")
        if kind == "hemisphere":
            if r2 < ztop:
                raise TranslationError("Cavity Mill clearance W must be >= top surface Z")
            rad = require(p, "rad", "Cavity Mill radius R")
            if rad <= 0:
                raise TranslationError("Cavity Mill radius R must be > 0")
            vals = {"cx": cx, "cy": cy, "ztop": xf.apply_z(ztop), "rad": rad * s,
                    "dz": z_len(xf, dz), "f": feed, "r2": xf.apply_z(r2),
                    "dir": cutting_dir(ex, None, False, xf)}
            call_sub(ex, blk, "dp_cavity_hemi", vals)
            end_z = r2
        elif kind == "toroid":
            if r2 < ztop:
                raise TranslationError("Cavity Mill clearance W must be >= top surface Z")
            rad = require(p, "rad", "Cavity Mill ring radius R")
            rmin = require(p, "rmin", "Cavity Mill channel radius D")
            if rmin <= 0 or rad < rmin:
                raise TranslationError("Cavity Mill toroid requires D > 0 and R >= D")
            vals = {"cx": cx, "cy": cy, "ztop": xf.apply_z(ztop), "rmaj": rad * s, "rmin": rmin * s,
                    "dz": z_len(xf, dz), "f": feed, "r2": xf.apply_z(r2)}
            call_sub(ex, blk, "dp_cavity_toroid", vals)
            end_z = r2
        else:  # linear: a rectangular cavity with a floor
            w = require(p, "w", "Cavity Mill X size I")
            h = require(p, "h", "Cavity Mill Y size J")
            depth = require(p, "depth", "Cavity Mill floor L")
            if abs(w) < EPS or abs(h) < EPS:
                raise TranslationError("Cavity Mill size I and J must not be 0")
            if depth >= ztop:
                raise TranslationError("Cavity Mill floor L must be below top surface Z")
            vals = {"cx": cx, "cy": cy, "w": abs(w) * s, "h": abs(h) * s, "cr": 0.0,
                    "z": xf.apply_z(depth), "r1": xf.apply_z(ztop), "r2": xf.apply_z(r2),
                    "dir": cutting_dir(ex, None, False, xf), "f": feed, "fp": 0.0,
                    "peck": z_len(xf, dz), "fin": 0.0, "ff": 0.0, "step": _pocket_step(ex, p, s),
                    "rot": xf.map_angle(0.0)}
            call_sub(ex, blk, "dp_cavity_rect", vals)
            end_z = max(ztop, r2)
        st.forget_position(xy=True, z=False)
        st.prog[2] = end_z
        st.out[2] = xf.apply_z(end_z)
        return

    # Real classic control 06b_event_C swept-profile cavity (starts at current tool position)
    x0, y0, z0 = st.prog[0], st.prog[1], st.prog[2]
    if x0 is None or y0 is None or z0 is None:
        missing_ax = "X" if x0 is None else ("Y" if y0 is None else "Z")
        raise TranslationError("Cavity Mill starts at the tool position, and the current %s "
                               "position is unknown" % missing_ax)
    feed = need_feed(ex, p)
    need_tool(ex, blk, "Cavity Mill")
    r_start = require(p, "rad", "Cavity Mill start radius R")
    r_end = p.get("rmin", r_start)
    if r_start <= 0 or r_end <= 0:
        raise TranslationError("Cavity Mill start radius R and end radius D must be > 0")
    length = require(p, "depth", "Cavity Mill length L")
    inc = require(p, "w", "Cavity Mill linear increment I")
    if abs(length) <= EPS or inc <= 0:
        raise TranslationError("Cavity Mill: I and L must be programmed (classic control fault 121)")
    a_start = p.get("cv_a", 0.0)
    a_end = p.get("cv_b", 180.0)
    if a_start < 0.0 or a_end > 180.0 or a_end <= a_start:
        raise TranslationError("Cavity Mill angles A and B must satisfy 0 <= A < B <= 180")
    s_start = p.get("side_start", 0.0)
    s_end = p.get("type", s_start)
    b_start = p.get("h", 0.0)
    b_end = p.get("dz", b_start)
    if s_start < 0 or s_end < 0 or b_start < 0 or b_end < 0:
        raise TranslationError("Cavity Mill side depths (S/T) and bottom flats (J/K) must be >= 0")
    sx, sy = xy_point(ex, x0, y0, "Cavity Mill")
    s = xf.scale
    if abs(s - abs(xf.sz)) > 1e-9:
        ex.warn(blk, "Cavity Mill uses XY scale (%s) for cross-section radii (Z scale differs)"
                % fmt(s, "inch"), once=("cavity_scale",))
    ux, uy = xf.apply_vec(1.0, 0.0)
    rot_deg = math.degrees(math.atan2(uy, ux))
    length_out = (-s if xf.mirrored else s) * length
    vals = {
        "sx": sx, "sy": sy, "zref": xf.apply_z(z0),
        "r_start": r_start * s, "r_end": r_end * s,
        "length": length_out, "inc": inc * s,
        "a_start": a_start, "a_end": a_end,
        "s_start": s_start * s, "s_end": s_end * s,
        "b_start": b_start * s, "b_end": b_end * s,
        "mode": g, "f": feed, "rot": rot_deg,
    }
    call_sub(ex, blk, "dp_cavity_swept", vals)
    end_xo, end_yo = xy_point(ex, x0, y0 + length, "Cavity Mill")
    st.prog = [x0, y0 + length, z0]
    st.out = [end_xo, end_yo, vals["zref"]]


def probe(ex, blk, p):
    st = ex.state
    clear_eia_cycle(st)
    no_rel(p)
    xf = st.xform()
    g = as_int(p, "mode", "probe cycle G") if "mode" in p else None
    if g in E.PROBE_UNSUPPORTED:
        raise TranslationError("Probe G%d (%s) writes tool or probe data: not translated; do it "
                               "by hand in LinuxCNC" % (g, E.PROBE_UNSUPPORTED[g]))
    if g not in E.PROBE_MODES:
        raise TranslationError("Probe needs a cycle G: G1 find surface or G2 find centre "
                               "(G0 G3 G4 G8 G9 are not translated)")
    mode = E.PROBE_MODES[g]
    feed = need_feed(ex, p)
    x = p["x"] if "x" in p else st.prog[0]
    y = p["y"] if "y" in p else st.prog[1]
    z = p["z"] if "z" in p else st.prog[2]
    if z is None:
        raise TranslationError("Probe: Z position unknown")
    xo, yo = xy_point(ex, x, y, "Probe start")
    dist = require(p, "dist", "Probe maximum travel L")
    if dist <= 0:
        raise TranslationError("Probe maximum travel must be > 0")
    if mode == 5:
        if "dia" not in p:
            raise TranslationError("Probe find centre (G2) needs the nominal diameter D")
        if p["dia"] <= 0:
            raise TranslationError("Probe find centre (G2) nominal diameter D must be > 0")
    if mode != 4:
        need_tool(ex, blk, "Probe")
    r2 = p.get("r2", z)
    if r2 < z:
        raise TranslationError("Probe clearance W must not be below probing Z")
    setwcs = as_int(p, "setwcs", "E") if "setwcs" in p else 0
    if not 0 <= setwcs <= 9:
        raise TranslationError("Probe can set work offsets 1-9 (G54..G59.3) only")
    if setwcs and not xf.is_identity:
        raise TranslationError("Probe E (set a work offset) with a Set Up, Rotate or Repeat "
                               "transform active: the offset would not match the program")
    vals = {"mode": mode, "x": xo, "y": yo, "z": xf.apply_z(z),
            "dist": z_len(xf, dist) if mode == 4 else dist * xf.scale,
            "f": feed, "dia": p.get("dia", 0.0) * xf.scale, "r2": xf.apply_z(r2),
            "setwcs": setwcs}
    call_sub(ex, blk, "dp_probe", vals)
    st.forget_position(xy=True, z=False)
    st.prog[2] = r2
    st.out[2] = vals["r2"]
    if setwcs:
        st.forget_position()


def macro(ex, blk, p):
    raise TranslationError("Macro Call (M) is not supported: stored ConvoMill macros have no "
                           "translation; rewrite the macro as events")


_EXT_CYCLE_SPECS = ext_cycles.emit_specs()


def ext_cycle(ex, blk, p):
    st = ex.state
    clear_eia_cycle(st)
    no_rel(p)
    xf = st.xform()
    g = as_int(p, "g", "Extended Cycle G") if "g" in p else 1
    spec = _EXT_CYCLE_SPECS.get(g)
    if spec is None:
        raise TranslationError("Extended Cycle (X): unknown G%d (valid G1..G19)" % g)
    sub_name, fields = spec
    u = 25.4 if st.units == "mm" else 1.0
    if g not in (15, 16):
        need_tool(ex, blk, sub_name)
    cyc_m = as_int(p, "m", "Cycle mode M") if (g in (15, 16) and "m" in p) else 1
    if g in (15, 16) and (cyc_m == 0 or (cyc_m == 8 and p.get("k", 0.0) > 0.0)):
        if "feed" in p:
            st.feed = p["feed"]
        feed = p["feed"] if "feed" in p else (st.feed if st.feed and st.feed > 0 else 10.0 * u)
    else:
        feed = need_feed(ex, p)
    if "q" in p:
        if p["q"] <= 0:
            raise TranslationError("%s: plunge feed Q must be > 0" % sub_name)
        fp = p["q"]
    else:
        fp = max(0.5 * feed, 0.1 * u)

    # a cycle without X/Y works at the tool's position; after an earlier Extended Cycle (or a
    # probe) that position is unknown, so it must be programmed (it used to fall back to X0 Y0)
    px = p["x"] if "x" in p else st.prog[0]
    py = p["y"] if "y" in p else st.prog[1]
    if px is None or py is None:
        raise TranslationError("Extended Cycle (X): the tool's %s position is unknown here (an "
                               "earlier cycle ends at an unknown point): program X and Y"
                               % ("X" if px is None else "Y"))
    xo, yo = xy_point(ex, px, py, sub_name)

    params = SUB_PARAMS[sub_name]
    vals = {params[0]: xo, params[1]: yo}
    if "f" in params:
        vals["f"] = feed
    if "fp" in params:
        vals["fp"] = fp

    if g == 18:
        x2 = p["i"] if "i" in p else px + 3.0 * u
        y2 = p["j"] if "j" in p else py
        x2o, y2o = xy_point(ex, x2, y2, "T-Slot end")
        vals["x2"] = x2o
        vals["y2"] = y2o

    for param_name, wkey, kind, default in fields:
        if wkey in p:
            raw = p[wkey]
        else:
            raw = default * u if kind in ("z", "len", "zlen") else default
        if kind == "z":
            vals[param_name] = xf.apply_z(raw)
        elif kind == "len":
            vals[param_name] = raw * xf.scale
        elif kind == "zlen":
            vals[param_name] = z_len(xf, raw)
        elif kind == "rot":
            vals[param_name] = xf.map_angle(raw)
        elif kind == "dir":
            # ConvoMill D0 = CW, D1 = CCW (blank = D0); dp_* subroutines take 0 = CCW, 1 = CW.
            dval = as_int(p, wkey, "Extended Cycle " + wkey.upper()) if wkey in p else int(round(raw))
            if dval not in (0, 1):
                raise TranslationError("%s: %s must be 0 or 1" % (sub_name, wkey.upper()))
            sub_dir = 1 - dval
            vals[param_name] = (1 - sub_dir) if xf.mirrored else sub_dir
        elif kind == "int":
            vals[param_name] = as_int(p, wkey, "Extended Cycle " + wkey.upper()) if wkey in p else int(round(raw))
        elif kind == "ff":
            if wkey in p:
                if p[wkey] < 0:
                    raise TranslationError("%s: finish feed B must be >= 0" % sub_name)
                vals[param_name] = p[wkey]
            else:
                vals[param_name] = 0.0
        else:
            vals[param_name] = float(raw)

    if g == 16 and xf.mirrored:
        vals["dy"] = -vals["dy"]

    if g in (1, 2, 3, 4) and "w" not in p:
        vals["r2"] = max(vals["r2"], vals["ztop"] + 0.5 * u * abs(xf.sz))

    call_sub(ex, blk, sub_name, vals)
    top_o = max(vals["ztop"], vals["r2"]) if g <= 4 else max(vals["r1"], vals["r2"])
    top_p = xf.inverse().apply_z(top_o)
    st.forget_position(xy=True, z=False)
    st.prog[2] = top_p
    st.out[2] = top_o


def graphics(ex, blk, p):
    pass   # display settings: only the (DP ...) comment


HANDLERS = {
    "position": position, "linear": linear, "arc": arc, "frame": frame, "circle": circle,
    "bolt_circle": bolt_circle, "repeat": repeat, "subroutine": subroutine, "dwell": dwell,
    "mfunc": mfunc, "text": text, "eia": eia, "setup": setup, "rotate": rotate,
    "cavity": cavity, "probe": probe, "macro": macro, "ext_cycle": ext_cycle, "graphics": graphics,
}

# events whose handler deals with header words itself (or that take none)
_NO_HEADER = {"mfunc", "repeat", "subroutine", "text", "eia", "setup", "rotate", "cavity",
              "probe", "macro", "ext_cycle", "graphics"}
# events that can move by deltas from an unknown position (G91 output)
_REL_OK = {"position", "linear"}


def run_event(ex, blk, ev):
    p = resolve(ex, blk, ev) if ev.key not in ("text", "eia") else Params()
    if blk.event_slash and ev.key != "position":
        ex.warn(blk, "(%s/): a slash after the event code has no known meaning: ignored"
                % blk.event)
    if ev.key not in _NO_HEADER and ev.header_words:
        apply_header(ex, blk, p)
        if any(k in p for k in ("hdr_tool", "hdr_h", "hdr_offset")):
            st = ex.state
            for name, w in p.words.items():
                if getattr(w, "slash", False):
                    wd = ev.word(w.letter)
                    if wd is not None and not wd.slash and wd.axis:
                        if st.prog[_AXES.index(wd.axis)] is None:
                            p.v[name] = w.value
                            p.rel.add(name)
    if p.rel and ev.key not in _REL_OK:
        raise rel_error(p)
    HANDLERS[ev.key](ex, blk, p)
