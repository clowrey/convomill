#!/usr/bin/env python3
"""check_ngc.py - run the linuxcnc/subroutines/dp_*.ngc subroutine tests through LinuxCNC's own interpreter
(linuxcnc/get-linuxcnc/rs274.sh) and check geometric facts in its canonical-command output.

Usage: python tests/linuxcnc/subroutines/check_ngc.py [-v] [NAME-FILTER ...]

Runs from Windows Python (through `wsl -d Ubuntu`) or from python3 inside WSL/Linux.
Test programs: tests/linuxcnc/subroutines/test_<sub>.ngc. Every case starts with a marker line

    (DEBUG, case NAME tool=#5410 [key=value ...])

followed by the `o<dp_...> call [..] [..]` line; the checker reads the call's arguments from the
source and the case's canon output from the MESSAGE the marker prints. Moves that only set up the
next case go after a `(DEBUG, setup)` line, which ends the previous case. Files ending in
`_aborts.ngc` hold invalid input: each case runs on its own (preamble + case) and must stop the
interpreter with `(abort, dp_...: ...)` before any motion; `expect=WORD` must appear in the message
and `tools=FILE` runs that case with a tool table from tests/linuxcnc/subroutines.
Exit status 0 when every check passes.
"""
import math
import os
import re
import subprocess
import sys
import tempfile

from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
HERE = str(folders.REPO / "tests/linuxcnc/subroutines")
REPO = str(folders.REPO)
DISTRO = os.environ.get("RS274_WSL_DISTRO", "Ubuntu")
TOL = 2e-4          # canon prints 4 decimals
VERBOSE = False


# ---------------------------------------------------------------------------------------------
# running the interpreter

def to_wsl(path):
    path = os.path.abspath(path)
    drive, rest = os.path.splitdrive(path)
    return "/mnt/" + drive[0].lower() + rest.replace("\\", "/")


def run_rs274(program, extra=()):
    """Return (exit status, stdout, stderr) of linuxcnc/get-linuxcnc/rs274.sh on a program file."""
    script = str(folders.REPO / "linuxcnc/get-linuxcnc/rs274.sh")
    if os.environ.get("CHECK_NGC_SUBPATH"):      # e.g. to try the checks on a modified copy of linuxcnc/subroutines/
        extra = ["--subpath", os.environ["CHECK_NGC_SUBPATH"]] + list(extra)
    if os.name == "nt":
        cmd = ["wsl", "-d", DISTRO, "-e", "bash", to_wsl(script), to_wsl(program)] + list(extra)
    else:
        cmd = ["bash", script, program] + list(extra)
    p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    return p.returncode, p.stdout.decode("utf-8", "replace"), p.stderr.decode("utf-8", "replace")


# ---------------------------------------------------------------------------------------------
# canon output -> motions and events

CANON_RE = re.compile(r"^\s*\d+\s+N\.*\s+([A-Z_0-9]+)\((.*)\)\s*$")


def nums(argstr):
    out = []
    for tok in re.split(r"[,\s]+", argstr.strip()):
        if tok:
            try:
                out.append(float(tok))
            except ValueError:
                pass
    return out


class Move:
    """One motion. kind: G0, G1, arc, probe, tap. pts: sampled points after the start."""

    def __init__(self, kind, start, end, feed, pts=None, centre=None, turn=0, radius=0.0, sweep=0.0):
        self.kind, self.start, self.end, self.feed = kind, start, end, feed
        self.pts = pts if pts is not None else [end]
        self.centre, self.turn, self.radius, self.sweep = centre, turn, radius, sweep

    def length_xy(self):
        return math.hypot(self.end[0] - self.start[0], self.end[1] - self.start[1])

    def is_null(self):
        return self.kind in ("G0", "G1") and all(abs(a - b) < 1e-9 for a, b in zip(self.start, self.end))

    def full_circle(self):
        return self.kind == "arc" and abs(abs(self.sweep) - 2 * math.pi) < 1e-3

    def __repr__(self):
        return "%s(%.4f %.4f %.4f -> %.4f %.4f %.4f F%g)" % ((self.kind,) + tuple(self.start) + tuple(self.end) + (self.feed,))


def arc_points(start, end, cx, cy, turn, step=0.004):
    sx, sy, sz = start
    ex, ey, ez = end
    a0 = math.atan2(sy - cy, sx - cx)
    a1 = math.atan2(ey - cy, ex - cx)
    r0 = math.hypot(sx - cx, sy - cy)
    r1 = math.hypot(ex - cx, ey - cy)
    if turn > 0:
        sweep = (a1 - a0) % (2 * math.pi)
        if sweep < 1e-7:
            sweep = 2 * math.pi
        sweep += (turn - 1) * 2 * math.pi
    else:
        sweep = -((a0 - a1) % (2 * math.pi))
        if sweep > -1e-7:
            sweep = -2 * math.pi
        sweep -= (-turn - 1) * 2 * math.pi
    n = max(16, min(4000, int(abs(sweep) * max(r0, r1) / step) + 1))
    pts = []
    for i in range(1, n + 1):
        t = i / n
        a = a0 + sweep * t
        r = r0 + (r1 - r0) * t
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a), sz + (ez - sz) * t))
    pts[-1] = tuple(end)
    return pts, sweep, (r0 + r1) / 2


class Case:
    def __init__(self, name, msg):
        self.name, self.msg = name, msg
        self.items = []      # Move objects and event tuples, in order
        self.metric = False  # G21 active when the case started
        self.rpm = 0.0       # programmed spindle speed when the case started
        self.start = None    # position when the marker was printed
        self.end = None
        self.messages = []
        self.tool = None
        m = re.search(r"tool=([-\d.]+)", msg)
        if m:
            self.tool = float(m.group(1))

    @property
    def moves(self):
        return [i for i in self.items if isinstance(i, Move)]

    @property
    def events(self):
        return [i for i in self.items if not isinstance(i, Move)]


def parse_canon(text):
    """Split the canon output into cases (by the 'case NAME' messages)."""
    pos = (0.0, 0.0, 0.0)
    feed = 0.0
    plane = "XY"
    metric = False
    rpm = 0.0
    cases = []
    cur = Case("_preamble", "")
    cur.start = pos
    for line in text.splitlines():
        m = CANON_RE.match(line)
        if not m:
            continue
        name, args = m.group(1), m.group(2)
        if name in ("MESSAGE", "COMMENT"):
            msg = args.strip()
            if msg.startswith('"') and msg.endswith('"'):
                msg = msg[1:-1]
            msg = msg.strip()
            if name == "MESSAGE":
                cm = re.match(r"case\s+(\S+)", msg) or re.match(r"(setup)$", msg)
                if cm:
                    cur.end = pos
                    cases.append(cur)
                    cur = Case(cm.group(1), msg)
                    cur.start = pos
                    cur.metric = metric
                    if metric and cur.tool:
                        cur.tool *= 25.4     # #5410 is in the machine's units, inches here, also after G21
                    cur.rpm = rpm
                else:
                    cur.messages.append(msg)
            continue
        if name == "USE_LENGTH_UNITS":
            metric = "MM" in args
            continue
        v = nums(args)
        if name == "SET_FEED_RATE":
            feed = v[0]
        elif name == "SET_SPINDLE_SPEED":
            rpm = v[-1]
        elif name == "SELECT_PLANE":
            plane = {"CANON_PLANE_XY": "XY", "CANON_PLANE_XZ": "XZ", "CANON_PLANE_YZ": "YZ"}.get(args.strip(), args)
        elif name in ("STRAIGHT_TRAVERSE", "STRAIGHT_FEED", "STRAIGHT_PROBE"):
            end = (v[0], v[1], v[2])
            kind = {"STRAIGHT_TRAVERSE": "G0", "STRAIGHT_FEED": "G1", "STRAIGHT_PROBE": "probe"}[name]
            cur.items.append(Move(kind, pos, end, feed))
            pos = end
        elif name == "ARC_FEED":
            fe, se, fa, sa, turn, ze = v[0], v[1], v[2], v[3], int(v[4]), v[5]
            if plane == "XY":
                end = (fe, se, ze)
                pts, sweep, r = arc_points(pos, end, fa, sa, turn)
                cur.items.append(Move("arc", pos, end, feed, pts, (fa, sa), turn, r, sweep))
            elif plane == "XZ":
                end = (se, ze, fe)
                pts_zx, sweep, r = arc_points((pos[2], pos[0], pos[1]), (fe, se, ze), fa, sa, turn)
                pts = [(p[1], p[2], p[0]) for p in pts_zx]
                cur.items.append(Move("arc", pos, end, feed, pts, (sa, fa), turn, r, sweep))
            else:
                cur.items.append(("error", "arc in plane " + plane))
                end = pos
            pos = end
        elif name == "RIGID_TAP":
            bottom = (v[0], v[1], v[2])
            back = (v[0], v[1], pos[2])
            cur.items.append(Move("tap", pos, back, feed, [bottom, back]))
            pos = back
        elif name == "DWELL":
            cur.items.append(("dwell", v[0]))
        elif name == "START_SPINDLE_CLOCKWISE":
            cur.items.append(("M3",))
        elif name == "START_SPINDLE_COUNTERCLOCKWISE":
            cur.items.append(("M4",))
        elif name == "STOP_SPINDLE_TURNING":
            cur.items.append(("M5",))
        elif name == "START_SPEED_FEED_SYNC":
            cur.items.append(("sync", v[0]))
        elif name == "SET_G5X_OFFSET":
            cur.items.append(("g5x", int(v[0])) + tuple(v[1:4]))
    cur.end = pos
    cases.append(cur)
    return cases


# ---------------------------------------------------------------------------------------------
# test program source -> case arguments

CALL_RE = re.compile(r"o<(\w+)>\s*call\s*(.*)$", re.I)
MARK_RE = re.compile(r"^\s*\(debug,\s*case\s+(\S+)(.*)\)\s*$", re.I)


def eval_arg(s):
    s = s.strip()
    try:
        return float(s)
    except ValueError:
        return float(eval(s, {"__builtins__": {}}, {}))


def parse_source(path):
    """Return (preamble lines, [(name, options, sub, args, block lines)])."""
    with open(path, encoding="utf-8") as fh:
        lines = fh.read().splitlines()
    pre, cases = [], []
    cur = None
    for ln in lines:
        m = MARK_RE.match(ln)
        if m:
            opts = dict(re.findall(r"(\w+)=(\S+)", m.group(2)))
            cur = [m.group(1), opts, None, None, [ln]]
            cases.append(cur)
            continue
        if cur is None:
            pre.append(ln)
            continue
        if re.match(r"^\s*M2\b", ln, re.I):
            cur = None
            continue
        cur[4].append(ln)
        c = CALL_RE.search(ln)
        if c and cur[2] is None:
            cur[2] = c.group(1).lower()
            cur[3] = [eval_arg(a) for a in re.findall(r"\[([^\]]*)\]", c.group(2))]
    return pre, [tuple(c) for c in cases]


# ---------------------------------------------------------------------------------------------
# helpers for checks

class Fail(Exception):
    pass


class Report:
    def __init__(self):
        self.fails = []
        self.count = 0

    def check(self, cond, what):
        self.count += 1
        if not cond:
            self.fails.append(what)
        return cond


def near(a, b, tol=TOL):
    return abs(a - b) <= tol


def cut_points(case, below=None, kinds=("G1", "arc", "tap")):
    """All sampled points of feed moves (optionally only those below a Z)."""
    out = []
    for mv in case.moves:
        if mv.kind not in kinds:
            continue
        for p in mv.pts:
            if below is None or p[2] < below - TOL:
                out.append(p)
    return out


def all_points(case):
    out = []
    for mv in case.moves:
        out.extend(mv.pts)
    return out


def min_z(case):
    pts = all_points(case)
    return min(p[2] for p in pts) if pts else None


def seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    l2 = dx * dx + dy * dy
    t = 0.0 if l2 == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / l2))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def polylines_at(case, zlevel, kinds=("G1", "arc")):
    """XY polylines of feed moves that stay at one Z level."""
    segs = []
    for mv in case.moves:
        if mv.kind not in kinds:
            continue
        if not (near(mv.start[2], zlevel) and near(mv.end[2], zlevel)):
            continue
        prev = mv.start
        for p in mv.pts:
            segs.append((prev[0], prev[1], p[0], p[1]))
            prev = p
    return segs


class Grid:
    """Bucketed segments for fast 'is this point within r of the toolpath' queries."""

    def __init__(self, segs, cell):
        self.cell = cell
        self.b = {}
        for s in segs:
            x0, x1 = sorted((s[0], s[2]))
            y0, y1 = sorted((s[1], s[3]))
            for i in range(int(math.floor(x0 / cell)) - 1, int(math.floor(x1 / cell)) + 2):
                for j in range(int(math.floor(y0 / cell)) - 1, int(math.floor(y1 / cell)) + 2):
                    self.b.setdefault((i, j), []).append(s)

    def dist(self, x, y):
        i, j = int(math.floor(x / self.cell)), int(math.floor(y / self.cell))
        best = float("inf")
        for s in self.b.get((i, j), ()):
            d = seg_dist(x, y, *s)
            if d < best:
                best = d
        return best


def uncovered(case, zlevel, tool_r, inside, bbox, n=60):
    """Grid points p of bbox with inside(p) true that no tool position at zlevel reaches."""
    segs = polylines_at(case, zlevel)
    if not segs:
        return ["no feed moves at Z %.4f" % zlevel]
    g = Grid(segs, max(tool_r, 1e-3))
    x0, y0, x1, y1 = bbox
    bad = []
    for i in range(n + 1):
        for j in range(n + 1):
            x = x0 + (x1 - x0) * i / n
            y = y0 + (y1 - y0) * j / n
            if inside(x, y) and g.dist(x, y) > tool_r + 1e-3 * max(1.0, tool_r):
                bad.append((round(x, 4), round(y, 4)))
    return bad


def cut_levels(case, r1):
    """Distinct Z levels of horizontal feed moves below r1."""
    levels = []
    for mv in case.moves:
        if mv.kind in ("G1", "arc") and near(mv.start[2], mv.end[2]) and mv.end[2] < r1 - TOL:
            if mv.length_xy() > 1e-6 or mv.kind == "arc":
                z = round(mv.end[2], 4)
                if not any(near(z, l) for l in levels):
                    levels.append(z)
    return sorted(levels, reverse=True)


def rrect_sdf(u, v, P, Q, c):
    """Signed distance from (u, v) to a rounded rectangle centred at 0 (half sizes P Q, corner c)."""
    qx, qy = abs(u) - (P - c), abs(v) - (Q - c)
    out = math.hypot(max(qx, 0.0), max(qy, 0.0)) + min(max(qx, qy), 0.0)
    return out - c


def common_checks(rep, case, end_z, label):
    rep.check(case.end is not None and near(case.end[2], end_z),
              "%s: end Z %.4f, expected %.4f" % (label, case.end[2], end_z))
    for e in case.events:
        if e[0] == "error":
            rep.check(False, "%s: %s" % (label, e[1]))


# ---------------------------------------------------------------------------------------------
# dp_hole

def hole_model(args, start, metric=False):
    """The move/event sequence the spec prescribes for one dp_hole call (null moves left out)."""
    x, y, z, r1, r2, cyc, f, dwell, peck, pclr, brk, pitch = args[:12]
    top = max(r1, r2)
    seq = []
    cz = start[2]
    if cz < top - 1e-9:
        seq.append(("G0", start[0], start[1], top))
        cz = top
    seq.append(("G0", x, y, cz))
    if cyc == 0:
        seq.append(("G0", x, y, top))
        return seq
    seq.append(("G0", x, y, r1))
    if cyc == 1:
        seq += [("G1", x, y, z), ("G0", x, y, r1)]
    elif cyc == 2:
        seq.append(("G1", x, y, z))
        if dwell > 0:
            seq.append(("dwell", dwell))
        seq.append(("G0", x, y, r1))
    elif cyc == 3:
        pc = pclr if pclr > 0 else (0.5 if metric else 0.02)
        if peck <= 0:
            seq.append(("G1", x, y, z))
        else:
            n = max(1, math.ceil((r1 - z) / peck - 1e-4))
            bot = r1
            for i in range(1, n + 1):
                nb = z if i == n else r1 - i * peck
                if i > 1 and not brk:
                    seq.append(("G0", x, y, min(bot + pc, r1)))
                seq.append(("G1", x, y, nb))
                bot = nb
                if i < n:
                    seq.append(("G0", x, y, r1 if not brk else min(bot + pc, r1)))
        seq.append(("G0", x, y, r1))
    elif cyc == 4:
        seq.append(("G1", x, y, z))
        if dwell > 0:
            seq.append(("dwell", dwell))
        seq += [("M4",), ("G1", x, y, r1), ("M3",)]
    elif cyc == 5:
        seq.append(("G1", x, y, z))
        if dwell > 0:
            seq.append(("dwell", dwell))
        seq.append(("G1", x, y, top))
    elif cyc == 7:
        seq += [("G1", x, y, z), ("M5",), ("G0", x, y, r1), ("M3",)]
    elif cyc == 8:
        seq += [("sync", pitch), ("tap", x, y, z)]
    seq.append(("G0", x, y, top))
    # drop null moves
    out, pos = [], tuple(start)
    for s in seq:
        if s[0] in ("G0", "G1"):
            if all(abs(a - b) < 1e-9 for a, b in zip(pos, s[1:])):
                continue
            pos = s[1:]
        out.append(s)
    return out


def actual_seq(case):
    seq = []
    for it in case.items:
        if isinstance(it, Move):
            if it.is_null():
                continue
            if it.kind == "tap":
                seq.append(("tap",) + tuple(it.pts[0]))
            else:
                seq.append((it.kind,) + tuple(it.end))
        elif it[0] in ("dwell", "M3", "M4", "M5", "sync"):
            seq.append(it)
    return seq


def same_seq(a, b):
    if len(a) != len(b):
        return False
    for p, q in zip(a, b):
        if p[0] != q[0] or len(p) != len(q):
            return False
        if any(not near(u, v, 5e-4) for u, v in zip(p[1:], q[1:])):
            return False
    return True


def check_dp_hole(rep, case, args, opts, label):
    x, y, z, r1, r2, cyc, f, dwell, peck, pclr, brk, pitch = args[:12]
    if cyc == 8 and pitch == 0:
        args = list(args)
        args[11] = f / case.rpm
    exp = hole_model(args, case.start, case.metric)
    act = actual_seq(case)
    rep.check(same_seq(exp, act), "%s: sequence differs\n  expected %s\n  actual   %s" % (label, exp, act))
    top = max(r1, r2)
    common_checks(rep, case, top, label)
    # nothing moves in XY below the clearance plane, nothing goes below z
    for p in all_points(case):
        if p[2] < top - TOL and p[2] < case.start[2] - TOL:
            if not rep.check(near(p[0], x) and near(p[1], y), "%s: XY motion below the clearance plane at %s" % (label, p)):
                break
    if cyc != 0:
        rep.check(near(min_z(case), z), "%s: deepest Z %.4f, expected %.4f" % (label, min_z(case), z))
        for mv in case.moves:
            if mv.kind == "G1":
                rep.check(near(mv.feed, f), "%s: feed %g, expected %g" % (label, mv.feed, f))
                break
    else:
        rep.check(not any(m.kind != "G0" for m in case.moves), "%s: position-only moved at feed" % label)


# ---------------------------------------------------------------------------------------------
# dp_bolt_circle

def bolt_holes(args):
    cx, cy, rad, a0, n, span, skip = args[:7]
    n = int(n)
    if abs(abs(span) - 360) < 1e-6:
        step = span / n
    else:
        step = span / (n - 1) if n > 1 else 0.0
    out = []
    for i in range(n):
        if i + 1 == skip:
            continue
        a = math.radians(a0 + i * step)
        out.append((cx + rad * math.cos(a), cy + rad * math.sin(a)))
    return out


def check_dp_bolt_circle(rep, case, args, opts, label):
    holes = bolt_holes(args)
    hargs = list(args[7:17])     # z r1 r2 cyc f dwell peck pclr brk pitch
    if hargs[3] == 8 and hargs[9] == 0:
        hargs[9] = hargs[4] / case.rpm
    exp, pos = [], case.start
    for hx, hy in holes:
        seq = hole_model([hx, hy] + hargs, pos, case.metric)
        exp += seq
        top = max(hargs[1], hargs[2])
        pos = (hx, hy, top) if seq else pos
    act = actual_seq(case)
    rep.check(same_seq(exp, act), "%s: sequence differs\n  expected %s\n  actual   %s" % (label, exp, act))
    # hole bottoms, in order
    z = hargs[0]
    bottoms = []
    for mv in case.moves:
        for p in mv.pts:
            if near(p[2], z) and (not bottoms or math.hypot(p[0] - bottoms[-1][0], p[1] - bottoms[-1][1]) > TOL):
                bottoms.append((p[0], p[1]))
    rep.check(len(bottoms) == len(holes), "%s: %d holes, expected %d" % (label, len(bottoms), len(holes)))
    for (bx, by), (hx, hy) in zip(bottoms, holes):
        rep.check(near(bx, hx) and near(by, hy), "%s: hole at %.4f %.4f, expected %.4f %.4f" % (label, bx, by, hx, hy))
    common_checks(rep, case, max(hargs[1], hargs[2]), label)


# ---------------------------------------------------------------------------------------------
# shared checks for the milling subroutines

def eff_step(step, tool_d):
    st = step if step > 0 else 0.6 * tool_d
    return min(st, 0.85 * tool_d)


def pass_levels(r1, z, peck):
    n = 1 if peck <= 0 else max(1, math.ceil((r1 - z) / peck - 1e-4))
    return [z if k == n else r1 - k * (r1 - z) / n for k in range(1, n + 1)], n


def check_passes(rep, case, r1, z, peck, label):
    exp, n = pass_levels(r1, z, peck)
    lv = cut_levels(case, r1)
    rep.check(len(lv) == n and all(near(a, b) for a, b in zip(lv, exp)),
              "%s: cutting levels %s, expected %s" % (label, lv, [round(e, 4) for e in exp]))
    mz = min_z(case)
    rep.check(mz is not None and near(mz, z), "%s: deepest Z %s, expected %.4f" % (label, mz, z))
    if peck > 0:
        prev = r1
        for l in lv:
            rep.check(prev - l <= peck + TOL, "%s: pass from %.4f to %.4f deeper than peck" % (label, prev, l))
            prev = l


def check_end_return(rep, case, top, label):
    """dp_circle / dp_frame: G0 Z r2 then G0 back to the entry XY."""
    mv = [m for m in case.moves if not m.is_null()]
    ok = (
        bool(mv)
        and mv[-1].kind == "G0"
        and near(mv[-1].end[2], top)
        and near(mv[-1].end[0], case.start[0])
        and near(mv[-1].end[1], case.start[1])
        and (
            (len(mv) >= 2 and mv[-2].kind == "G0" and near(mv[-2].end[2], top))
            or mv[-1].length_xy() < 1e-6
        )
    )
    rep.check(ok, "%s: does not end with G0 Z%.4f and G0 back to the entry XY %.4f %.4f (last moves %s)"
              % (label, top, case.start[0], case.start[1], mv[-2:]))


def check_approach(rep, case, top, r1, label):
    """Climb first if below the clearance plane; until the tool first goes below r1, XY moves are
    rapids at or above the clearance plane; no rapid ever ends below r1."""
    for m in case.moves:
        if m.end[2] < r1 - TOL:
            break
        if m.is_null() or m.length_xy() < 1e-6:
            continue
        if not rep.check(m.kind == "G0" and m.start[2] >= top - TOL,
                         "%s: XY move %s before the cut is not a rapid at the clearance plane" % (label, m)):
            break
    for m in case.moves:
        if m.kind == "G0":
            rep.check(m.end[2] >= r1 - TOL, "%s: rapid below r1: %s" % (label, m))


def feed_points_below(case, zlim):
    """Points of feed moves (G1, arcs) that are below zlim, with the feed of their move."""
    out = []
    for m in case.moves:
        if m.kind not in ("G1", "arc"):
            continue
        for p in m.pts:
            if p[2] < zlim - TOL:
                out.append((p, m.feed))
    return out


# ---------------------------------------------------------------------------------------------
# dp_circle

def check_dp_circle(rep, case, args, opts, label):
    cx, cy, dia, z, r1, r2, typ, d, f, fp, peck, fin, ff, step, helix = args[:15]
    typ = int(typ)
    tr = case.tool / 2
    R = dia / 2
    top = max(r1, r2)
    fp = fp or f
    ff = ff or f
    if typ == 0:
        fin = 0
    common_checks(rep, case, top, label)
    check_end_return(rep, case, top, label)
    check_approach(rep, case, top, r1, label)
    check_passes(rep, case, r1, z, peck, label)
    pts = feed_points_below(case, r1 + TOL * 2)
    dist = [(math.hypot(p[0] - cx, p[1] - cy), p, fe) for p, fe in pts]
    if not rep.check(dist, "%s: no cutting moves" % label):
        return
    atz = [t for t in dist if near(t[1][2], z)]
    if typ == 0:
        bad = [t for t in dist if not near(t[0], R, 5e-4)]
        rep.check(not bad, "%s: tool-centre path leaves the circle: %s" % (label, bad[:1]))
    elif typ in (1, 3):
        rc = R - tr
        mx = max(t[0] for t in dist)
        rep.check(mx <= rc + 5e-4, "%s: tool centre %.4f from the centre, limit %.4f (gouges the wall)" % (label, mx, rc))
        rep.check(atz and max(t[0] for t in atz) >= rc - 5e-4, "%s: the wall at depth z is never reached" % label)
        if fin > 0 and ff != f:
            rough = [t[0] for t in dist if near(t[2], f)]
            rep.check(max(rough) <= rc - fin + 5e-4, "%s: roughing comes closer than fin to the wall" % label)
    elif typ == 2:
        rc = R + tr
        mn = min(t[0] for t in dist)
        rep.check(mn >= rc - 5e-4, "%s: tool centre %.4f from the centre, limit %.4f (gouges the part)" % (label, mn, rc))
        rep.check(atz and min(t[0] for t in atz) <= rc + 5e-4, "%s: the wall at depth z is never reached" % label)
        if fin > 0 and ff != f:
            rough = [t[0] for t in dist if near(t[2], f)]
            rep.check(min(rough) >= rc + fin - 5e-4, "%s: roughing comes closer than fin to the wall" % label)
    # direction of every full circle: climb = CCW inside/centre/pocket, CW outside
    s = -1 if typ == 2 else 1
    if d == 1:
        s = -s
    circles = [m for m in case.moves if m.full_circle()]
    rep.check(circles and all((m.turn > 0) == (s > 0) for m in circles),
              "%s: full circles not all %s" % (label, "CCW" if s > 0 else "CW"))
    # classic control Circle Mill starts directly at 6 o'clock (-Y) with no synthetic quarter-circle lead arcs
    quarters = [m for m in case.moves if m.kind == "arc" and abs(abs(m.sweep) - math.pi / 2) < 1e-3]
    rep.check(not quarters, "%s: unexpected quarter-circle lead arcs (%d)" % (label, len(quarters)))
    hel = helix and typ != 2
    _, n = pass_levels(r1, z, peck)
    # helix: no straight plunge below r1; each helix turn drops at most one pass
    helices = [m for m in case.moves if m.kind == "arc" and not near(m.start[2], m.end[2])]
    if hel:
        rep.check(len(helices) == n, "%s: %d helix turns, expected %d" % (label, len(helices), n))
        plunges = [m for m in case.moves if m.kind == "G1" and m.end[2] < m.start[2] - TOL]
        rep.check(not plunges, "%s: straight plunges with helix on: %s" % (label, plunges[:1]))
        for h in helices:
            rep.check(h.start[2] - h.end[2] <= (peck if peck > 0 else r1 - z) + TOL, "%s: helix too steep" % label)
            rep.check(near(h.feed, fp), "%s: helix feed %g, expected %g" % (label, h.feed, fp))
    else:
        rep.check(not helices, "%s: helix without helix=1" % label)
        for m in case.moves:
            if m.kind == "G1" and m.end[2] < m.start[2] - TOL:
                rep.check(near(m.feed, fp), "%s: plunge feed %g, expected %g" % (label, m.feed, fp))
    # pocket: stepover between rings and full coverage of every level
    if typ == 3:
        st = eff_step(step, case.tool)
        levels, _ = pass_levels(r1, z, peck)
        for lz in levels:
            radii = sorted(set(round(m.radius, 4) for m in circles if near(m.end[2], lz)))
            gaps = [b - a for a, b in zip([0.0] + radii, radii)]
            rep.check(radii and max(gaps) <= st + TOL, "%s: ring spacing %s above stepover %.4f at Z %.4f"
                      % (label, gaps, st, lz))
            limit = R - (fin if not near(lz, z) else 0) - 0.002
            bad = uncovered(case, lz, tr, lambda x, y: math.hypot(x - cx, y - cy) <= limit,
                            (cx - R, cy - R, cx + R, cy + R))
            rep.check(not bad, "%s: material left at Z %.4f, e.g. %s" % (label, lz, bad[:3]))


# ---------------------------------------------------------------------------------------------
# dp_frame (and dp_cavity_rect, which is a dp_frame pocket)

def signed_area(segs):
    return 0.5 * sum(ax * by - bx * ay for ax, ay, bx, by in segs)


def axis_crossings(segs, along_v):
    """Distances from 0 where the local path crosses the +v half-axis (along_v) or the -u half-axis."""
    out = []
    for ax, ay, bx, by in segs:
        if along_v:          # line u = 0, v >= 0
            a, b, pa, pb = ax, bx, ay, by
        else:                # line v = 0, u <= 0
            a, b, pa, pb = ay, by, -ax, -bx
        if abs(a) < 1e-7 and abs(b) < 1e-7:
            cand = [pa, pb]
        elif (a <= 1e-7 and b >= -1e-7) or (a >= -1e-7 and b <= 1e-7):
            t = a / (a - b) if abs(a - b) > 1e-12 else 0.0
            cand = [pa + (pb - pa) * t]
        else:
            cand = []
        for c in cand:
            if c >= -1e-6:
                out.append(max(c, 0.0))
    vals = []
    for c in sorted(out):
        if not vals or c - vals[-1] > 5e-4:
            vals.append(c)
    return vals


def check_dp_frame(rep, case, args, opts, label):
    cx, cy, w, h, cr, z, r1, r2, typ, d, f, fp, peck, fin, ff, step, rot = args[:17]
    typ = int(typ)
    tr = case.tool / 2
    a, b = w / 2, h / 2
    top = max(r1, r2)
    fp = fp or f
    ff = ff or f
    if typ == 0:
        fin = 0
    cs, sn = math.cos(math.radians(rot)), math.sin(math.radians(rot))

    def loc(p):
        dx, dy = p[0] - cx, p[1] - cy
        return dx * cs + dy * sn, -dx * sn + dy * cs

    common_checks(rep, case, top, label)
    check_end_return(rep, case, top, label)
    check_approach(rep, case, top, r1, label)
    check_passes(rep, case, r1, z, peck, label)
    pts = feed_points_below(case, r1 + 2 * TOL)
    if not rep.check(pts, "%s: no cutting moves" % label):
        return
    atz = [p for p, fe in pts if near(p[2], z)]
    if typ == 0:
        bad = [p for p, fe in pts if abs(rrect_sdf(*loc(p), a, b, cr)) > 5e-4]
        rep.check(not bad, "%s: tool-centre path leaves the outline: %s" % (label, bad[:1]))
    elif typ in (1, 3, 4):
        P, Q, c = a - tr, b - tr, max(cr, tr) - tr
        worst = max(rrect_sdf(*loc(p), P, Q, c) for p, fe in pts)
        rep.check(worst <= 5e-4, "%s: tool centre %.4f outside the allowed rectangle (gouges a wall)" % (label, worst))
        rep.check(atz and max(rrect_sdf(*loc(p), P, Q, c) for p in atz) >= -5e-4,
                  "%s: the walls at depth z are never reached" % label)
        if fin > 0 and ff != f:
            rough = [rrect_sdf(*loc(p), P, Q, c) for p, fe in pts if near(fe, f)]
            rep.check(max(rough) <= -fin + 5e-4, "%s: roughing comes closer than fin to a wall" % label)
    elif typ == 2:
        worst = min(rrect_sdf(*loc(p), a, b, cr) for p, fe in pts)
        rep.check(worst >= tr - 5e-4, "%s: tool centre only %.4f from the outline (gouges the part)" % (label, worst))
        rep.check(atz and min(rrect_sdf(*loc(p), a, b, cr) for p in atz) <= tr + 5e-4,
                  "%s: the walls at depth z are never reached" % label)
        if fin > 0 and ff != f:
            rough = [rrect_sdf(*loc(p), a, b, cr) for p, fe in pts if near(fe, f)]
            rep.check(min(rough) >= tr + fin - 5e-4, "%s: roughing comes closer than fin to the part" % label)
    # direction: climb = CCW except outside
    s = -1 if typ == 2 else 1
    if d == 1:
        s = -s
    levels, n = pass_levels(r1, z, peck)
    for lz in levels:
        segs = [loc((x0, y0)) + loc((x1, y1)) for x0, y0, x1, y1 in polylines_at(case, lz)]
        area = signed_area(segs)
        if abs(area) > 1e-6:
            rep.check((area > 0) == (s > 0), "%s: path at Z %.4f runs %s, expected %s"
                      % (label, lz, "CCW" if area > 0 else "CW", "CCW" if s > 0 else "CW"))
    # classic control Frame Mill starts at the lower-left tangent with no synthetic quarter-circle lead arcs.
    if cr < 1e-6 and typ == 0:
        leads = [m for m in case.moves if m.kind == "arc"]
        rep.check(not leads, "%s: unexpected arcs on a sharp tool-centre contour" % label)
    # pockets: stepover between rings and coverage of every level
    if typ in (3, 4):
        st = eff_step(step, case.tool)
        Pf, Qf = a - tr, b - tr
        Pr, Qr = Pf - fin, Qf - fin
        cin = max(cr, tr)
        for lz in levels:
            segs = [(loc((x0, y0)) + loc((x1, y1))) for x0, y0, x1, y1 in polylines_at(case, lz)]
            last = near(lz, z)
            vals = axis_crossings(segs, Pr >= Qr)
            lim = Qr if Pr >= Qr else Pr
            rough = [0.0] + [v for v in vals if v <= lim + 5e-4]
            gaps = [q - p for p, q in zip(rough, rough[1:])]
            if typ == 4 and lim <= 0.85 * case.tool:
                rep.check(len(rough) <= 2 or (len(rough) == 3 and rough[1] < 5e-4),
                          "%s: narrow pocket not one centre pass plus walls: %s" % (label, rough))
            else:
                rep.check(not gaps or max(gaps) <= st + TOL, "%s: ring spacing %s above stepover %.4f at Z %.4f"
                          % (label, [round(g, 4) for g in gaps], st, lz))
            # cleared region = the outermost tool-centre contour grown by the tool radius
            off = 0.0 if last else fin
            corner = max(cin - tr - off, 0.0) + tr
            bad = uncovered(case, lz, tr,
                            lambda x, y: rrect_sdf(*loc((x, y)), a - off, b - off, corner) <= -0.002,
                            (cx - a - b, cy - a - b, cx + a + b, cy + a + b), n=70)
            rep.check(not bad, "%s: material left at Z %.4f, e.g. %s" % (label, lz, bad[:3]))


# ---------------------------------------------------------------------------------------------
# dp_cavity_rect, dp_cavity_hemi, dp_cavity_toroid

def check_dp_cavity_rect(rep, case, args, opts, label):
    cx, cy, w, h, cr, z, r1, r2, d, f, fp, peck, fin, ff, step, rot = args[:16]
    check_dp_frame(rep, case, [cx, cy, w, h, cr, z, r1, r2, 3, d, f, fp, peck, fin, ff, step, rot, 0], opts, label)


def check_ball_cavity(rep, case, label, ztop, depth, dz, r2, s, ball_dist, level_extent):
    """Shared checks for the ball-end cavities. ball_dist(x, y, zc) is how far the ball with its
    centre there pokes out of the cavity (<= 0 when it stays inside), level_extent(zt) the expected
    (min, max) radius of the ball centre at a tip level zt."""
    tr = case.tool / 2
    common_checks(rep, case, r2, label)
    za = min(ztop + dz, r2)
    check_approach(rep, case, r2, za, label)
    mv = [m for m in case.moves if not m.is_null()]
    rep.check(mv and mv[-1].kind == "G0" and mv[-1].length_xy() < 1e-6,
              "%s: does not end with a straight-up G0" % label)
    n = max(1, math.ceil(depth / dz - 1e-4))
    mz = min_z(case)
    rep.check(near(mz, ztop - depth), "%s: deepest Z %.4f, expected %.4f" % (label, mz, ztop - depth))
    # the ball never leaves the cavity: its centre stays on or inside the tool-centre surface
    worst = 0.0
    for m in case.moves:
        if m.kind in ("G1", "arc"):
            for p in m.pts:
                if p[2] < ztop - TOL:
                    worst = max(worst, ball_dist(p[0], p[1], p[2] + tr))
    rep.check(worst <= 5e-4, "%s: ball centre %.4f outside the tool-centre surface (gouges the cavity)" % (label, worst))
    # levels: equal steps of at most dz; each level reaches its wall; rings at most a tool radius apart
    for k in range(1, n + 1):
        zt = ztop - depth * k / n
        lo, hi = level_extent(zt)
        radii = [m.radius for m in case.moves if m.full_circle() and near(m.end[2], zt)]
        if hi < 1e-6:
            continue
        if not rep.check(radii, "%s: no circles at level %.4f" % (label, zt)):
            continue
        rep.check((lo < 1e-6 or near(min(radii), lo, 5e-4)) and near(max(radii), hi, 5e-4),
                  "%s: level %.4f circles span %.4f..%.4f, expected %.4f..%.4f" % (label, zt, min(radii), max(radii), lo, hi))
        rr = sorted(radii)
        if lo < 1e-6:
            rr = [0.0] + rr
        gaps = [b - a for a, b in zip(rr, rr[1:])]
        rep.check(not gaps or max(gaps) <= tr + TOL, "%s: rings %s more than a tool radius apart" % (label, gaps))
    circles = [m for m in case.moves if m.full_circle()]
    rep.check(all((m.turn > 0) == (s > 0) for m in circles), "%s: circles not all %s" % (label, "CCW" if s > 0 else "CW"))
    plunges = [m for m in case.moves if m.kind == "G1" and m.end[2] < m.start[2] - TOL]
    rep.check(all(m.start[2] - m.end[2] <= dz + TOL for m in plunges[1:]), "%s: a level deeper than dz" % label)


def check_dp_cavity_hemi(rep, case, args, opts, label):
    cx, cy, ztop, rad, dz, f, r2, d = args[:8]
    tr = case.tool / 2
    rc = rad - tr

    def ball_dist(x, y, zc):
        rho, hgt = math.hypot(x - cx, y - cy), zc - ztop
        if hgt <= 0:
            return math.hypot(rho, hgt) - rc
        # ball centre above the top: what is below ztop must fit in the top opening
        return rho + math.sqrt(max(tr * tr - hgt * hgt, 0.0)) - rad if hgt < tr else -1.0

    def extent(zt):
        e = zt + tr - ztop
        return 0.0, math.sqrt(max(rc * rc - e * e, 0.0))

    check_ball_cavity(rep, case, label, ztop, rad, dz, r2, -1 if d == 1 else 1, ball_dist, extent)


def check_dp_cavity_toroid(rep, case, args, opts, label):
    cx, cy, ztop, rmaj, rmin, dz, f, r2 = args[:8]
    tr = case.tool / 2
    rc = rmin - tr

    def ball_dist(x, y, zc):
        off, hgt = abs(math.hypot(x - cx, y - cy) - rmaj), zc - ztop
        if hgt <= 0:
            return math.hypot(off, hgt) - rc
        return off + math.sqrt(max(tr * tr - hgt * hgt, 0.0)) - rmin if hgt < tr else -1.0

    def extent(zt):
        e = zt + tr - ztop
        hw = math.sqrt(max(rc * rc - e * e, 0.0))
        return rmaj - hw, rmaj + hw

    check_ball_cavity(rep, case, label, ztop, rmin, dz, r2, 1, ball_dist, extent)


# ---------------------------------------------------------------------------------------------
# dp_probe (rs274's G38.2 "touches" at the end of the probe move)

def probe_model(args, tr):
    """Probe targets, results (px, py, pz, pd) and the axes setwcs sets, as the spec describes."""
    mode, x, y, z, dist, f, dia, r2, setwcs = args[:9]
    mode = int(mode)
    if mode <= 3:
        dx, dy = [(1, 0), (-1, 0), (0, 1), (0, -1)][mode]
        t = (x + dx * dist, y + dy * dist, z)
        return [t], (t[0] + dx * tr, t[1] + dy * tr, z, 0.0), ("x" if mode <= 1 else "y"), (x, y)
    if mode == 4:
        t = (x, y, z - dist)
        return [t], (x, y, z - dist, 0.0), "z", (x, y)
    if mode == 5:
        reach = dia / 2 - tr + dist
        ts = [(x + reach, y, z), (x - reach, y, z), (x, y + reach, z), (x, y - reach, z)]
        return ts, (x, y, z, 2 * reach + 2 * tr), "xy", (x, y)
    inner = dia / 2 + tr - dist
    ts = [(x + inner, y, z), (x - inner, y, z), (x, y + inner, z), (x, y - inner, z)]
    return ts, (x, y, z, 2 * inner - 2 * tr), "xy", (x, y)


def check_dp_probe(rep, case, args, opts, label):
    mode, x, y, z, dist, f, dia, r2, setwcs = args[:9]
    tr = case.tool / 2
    targets, res, axes, endxy = probe_model(args, tr)
    common_checks(rep, case, r2, label)
    probes = [m for m in case.moves if m.kind == "probe"]
    rep.check(len(probes) == len(targets), "%s: %d probe moves, expected %d" % (label, len(probes), len(targets)))
    for pm, t in zip(probes, targets):
        rep.check(all(near(a, b) for a, b in zip(pm.end, t)), "%s: probe to %s, expected %s" % (label, pm.end, t))
        rep.check(near(pm.start[2], z) or mode == 4, "%s: probing at Z %.4f, expected %.4f" % (label, pm.start[2], z))
        moved = [abs(a - b) > 1e-6 for a, b in zip(pm.start, pm.end)]
        rep.check(sum(moved) == 1, "%s: probe move not along one axis: %s" % (label, pm))
        rep.check(near(pm.feed, f), "%s: probe feed %g, expected %g" % (label, pm.feed, f))
    for m in case.moves:
        rep.check(not (m.kind == "G0" and m.end[2] < m.start[2] - TOL), "%s: rapid move down %s" % (label, m))
    rep.check(near(case.end[0], endxy[0]) and near(case.end[1], endxy[1]),
              "%s: ends at %s, expected above %s" % (label, case.end, endxy))
    for msg in case.messages:
        m = re.match(r"result px=(\S+) py=(\S+) pz=(\S+) pd=(\S+)", msg)
        if m:
            got = [float(v) for v in m.groups()]
            rep.check(all(near(a, b) for a, b in zip(got, res)), "%s: results %s, expected %s" % (label, got, res))
        m = re.match(r"wcs n=(\d+) x=(\S+) y=(\S+) z=(\S+)", msg)
        if m:
            got = [float(v) for v in m.groups()[1:]]
            exp = [res[0] if "x" in axes else 0.0, res[1] if "y" in axes else 0.0, res[2] if "z" in axes else 0.0]
            rep.check(int(m.group(1)) == setwcs and all(near(a, b) for a, b in zip(got, exp)),
                      "%s: work offset %s %s, expected %d %s" % (label, m.group(1), got, setwcs, exp))


def check_dp_cavity_swept(rep, case, args, opts, label):
    (sx, sy, zref, r_start, r_end, length, inc,
     a_start, a_end, s_start, s_end, b_start, b_end, mode, f, rot) = args[:16]
    tr = case.tool / 2
    clr = 2.54 if case.metric else 0.1
    common_checks(rep, case, zref, label)
    n = max(1, math.ceil(abs(length) / inc - 1e-4))
    ca = math.cos(math.radians(rot))
    sa = math.sin(math.radians(rot))
    end_x = sx - length * sa
    end_y = sy + length * ca
    rep.check(near(case.end[0], end_x) and near(case.end[1], end_y) and near(case.end[2], zref),
              "%s: ends at %s, expected (%g, %g, %g)" % (label, case.end, end_x, end_y, zref))
    max_half_w = max(b_start + r_start, b_end + r_end) + (tr if int(round(mode)) == 9 else -tr)
    if int(round(mode)) == 8:
        exp_min_z = min(
            zref - clr - (s_start + t * (s_end - s_start))
            - (r_start + t * (r_end - r_start) - tr) * math.sin(math.radians(min(90.0, max(a_start, min(a_end, 90.0)))))
            for t in (k / n for k in range(n + 1))
        )
        rep.check(near(min_z(case), exp_min_z, 5e-3),
                  "%s: min Z %.4f, expected %.4f" % (label, min_z(case), exp_min_z))
    else:
        exp_min_z = zref - clr - max(r_start + tr + s_start, r_end + tr + s_end)
        rep.check(near(min_z(case), exp_min_z, 5e-3),
                  "%s: convex min Z %.4f, expected %.4f" % (label, min_z(case), exp_min_z))
        # crown reaches zapex = zref - clr along a_start <= 90 <= a_end
        if a_start <= 90.0 <= a_end:
            arch_zs = [
                p[2] for m in case.moves
                if m.kind in ("G1", "arc") and m.start[2] < zref - 1e-4 and m.end[2] < zref - 1e-4
                for p in m.pts
            ]
            rep.check(arch_zs and near(max(arch_zs), zref - clr, 5e-3),
                      "%s: convex apex %.4f, expected %.4f" % (label, max(arch_zs) if arch_zs else -999, zref - clr))
    # Verify local X extent stays within +-max_half_w across all cutting moves
    worst_lx = max(
        abs((p[0] - sx) * ca + (p[1] - sy) * sa)
        for m in case.moves if m.kind in ("G1", "arc") for p in m.pts
    )
    rep.check(worst_lx <= max_half_w + 5e-4,
              "%s: local X extent %.4f exceeds %.4f" % (label, worst_lx, max_half_w))


# ---------------------------------------------------------------------------------------------

# ---------------------------------------------------------------------------------------------
# Extended conversational cycles (18 modern subroutines)

def _all_feed_pts(case, zlim):
    return [p for p, _fe in feed_points_below(case, zlim)]


def check_dp_oval_bowl(rep, case, args, opts, label):
    cx, cy, ztop, zbot, lx, wy, dz, step, rot, f, fp, r2, d = args[:13]
    tr = case.tool / 2
    a, b = lx / 2, wy / 2
    c = ztop - zbot
    top = max(ztop, r2)
    cs, sn = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    common_checks(rep, case, top, label)
    check_approach(rep, case, top, ztop, label)
    pts = _all_feed_pts(case, ztop + 2 * TOL)
    rep.check(bool(pts), "%s: no cutting moves" % label)
    if not pts:
        return
    mz = min(p[2] for p in pts)
    rep.check(near(mz, zbot), "%s: deepest Z %.4f, expected %.4f" % (label, mz, zbot))
    # Ball sphere non-gouging sample: every point on ball centered at (lx, ly, zc) must lie above bowl surface
    worst = -999.0
    for px, py, pz in pts:
        dx, dy = px - cx, py - cy
        ux = dx * cs + dy * sn
        uy = -dx * sn + dy * cs
        zc = pz + tr
        for phi in (0, 22.5, 45, 67.5, 90):
            pr = tr * math.sin(math.radians(phi))
            zp = zc - tr * math.cos(math.radians(phi))
            if zp >= ztop - 1e-4 or zp <= zbot - 1e-4:
                continue
            zs = ztop - zp
            fac = math.sqrt(max(0.0, 1.0 - (zs / c) ** 2))
            if fac <= 1e-6:
                continue
            # radial offset on ellipse scaling
            dist_ell = math.hypot(ux / max(1e-6, a * fac), uy / max(1e-6, b * fac))
            scale_x = math.hypot(ux, uy)
            # check ball perimeter shifted outward along local vector
            nx = (ux / scale_x) if scale_x > 1e-6 else 1.0
            ny = (uy / scale_x) if scale_x > 1e-6 else 0.0
            q_val = ((ux + pr * nx) / (a * fac)) ** 2 + ((uy + pr * ny) / (b * fac)) ** 2
            worst = max(worst, q_val - 1.0)
    rep.check(worst <= 0.02, "%s: ball gouges ellipsoid wall (norm excess %.4f)" % (label, worst))


def check_dp_stadium_bowl(rep, case, args, opts, label):
    cx, cy, ztop, zbot, slen, wid, dz, step, rot, f, fp, r2, d = args[:13]
    tr = case.tool / 2
    rw = wid / 2
    half_flat = max(0.0, (slen - wid) / 2)
    h = ztop - zbot
    rs = (rw * rw + h * h) / (2 * h)
    zsc = zbot + rs
    top = max(ztop, r2)
    cs, sn = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    common_checks(rep, case, top, label)
    check_approach(rep, case, top, ztop, label)
    pts = _all_feed_pts(case, ztop + 2 * TOL)
    rep.check(bool(pts), "%s: no cutting moves" % label)
    if not pts:
        return
    rep.check(near(min(p[2] for p in pts), zbot), "%s: deepest Z %.4f != %.4f" % (label, min(p[2] for p in pts), zbot))
    worst = 0.0
    # check trough SDF (flat straight spine + circular endcaps of radius rw, depth h -> rs)
    for px, py, pz in pts:
        if pz > ztop - tr + 1e-4:
            continue
        dx, dy = px - cx, py - cy
        ux = abs(dx * cs + dy * sn)
        uy = abs(-dx * sn + dy * cs)
        d_axis = math.hypot(max(0.0, ux - half_flat), uy)
        d_sph = math.hypot(d_axis, zsc - (pz + tr))
        worst = max(worst, d_sph - (rs - tr))
    rep.check(worst <= 2e-3, "%s: ball center leaves trough offset sphere by %.4f" % (label, worst))
    # Verify both semicircular endcaps are swept outward (max ux exceeds half_flat + outer rw * 0.8)
    max_ux = max(abs((px - cx) * cs + (py - cy) * sn) for px, py, _ in pts)
    rep.check(max_ux >= half_flat + 0.05, "%s: endcap arcs curved inward instead of outward (max_ux=%.4f)" % (label, max_ux))


def check_dp_dish_sphere(rep, case, args, opts, label):
    cx, cy, ztop, zbot, dia, dz, step, mode, f, fp, r2, d = args[:12]
    tr = case.tool / 2
    r_open = dia / 2
    h = ztop - zbot
    rs = (r_open * r_open + h * h) / (2 * h)
    top = max(ztop, r2)
    common_checks(rep, case, top, label)
    check_approach(rep, case, top, ztop, label)
    pts = _all_feed_pts(case, ztop + 2 * TOL)
    rep.check(bool(pts), "%s: no cutting moves" % label)
    if not pts:
        return
    rep.check(near(min(p[2] for p in pts), zbot), "%s: deepest Z %.4f != %.4f" % (label, min(p[2] for p in pts), zbot))
    if int(mode) == 0:
        zsc = zbot + rs
        for px, py, pz in pts:
            r = math.hypot(px - cx, py - cy)
            if pz <= ztop - tr + 1e-4:
                rep.check(math.hypot(r, zsc - (pz + tr)) <= rs - tr + 2e-3,
                          "%s: concave dish overcut at r=%.4f z=%.4f" % (label, r, pz))
                break_on = math.hypot(r, zsc - (pz + tr)) > rs - tr + 2e-3
                if break_on:
                    break
    else:
        zsc = ztop - rs
        worst = min(math.hypot(math.hypot(px - cx, py - cy), (pz + tr) - zsc) for px, py, pz in pts)
        rep.check(worst >= rs + tr - 2e-3, "%s: convex dome gouged (min dist %.4f < %.4f)" % (label, worst, rs + tr))


def check_dp_cone_bore(rep, case, args, opts, label):
    cx, cy, ztop, zbot, tdia, bdia, dz, step, mode, f, fp, r2, d = args[:13]
    top = max(ztop, r2)
    common_checks(rep, case, top, label)
    check_approach(rep, case, top, ztop, label)
    pts = _all_feed_pts(case, ztop + 2 * TOL)
    rep.check(bool(pts), "%s: no cutting moves" % label)
    if not pts:
        return
    rep.check(near(min(p[2] for p in pts), zbot), "%s: deepest Z %.4f != %.4f" % (label, min(p[2] for p in pts), zbot))
    tr = case.tool / 2
    r_top, r_bot = tdia / 2, bdia / 2
    h = ztop - zbot
    off = ((r_top - r_bot) / h * math.hypot(r_top - r_bot, h) / max(1e-6, (r_top - r_bot)) * tr) if False else 0.0
    if int(mode) == 1:
        # normal offset along cone wall
        sn_wall = math.hypot(r_top - r_bot, h)
        off = tr * (sn_wall - (r_top - r_bot)) / h
    else:
        off = tr
    worst = max(math.hypot(px - cx, py - cy) - (r_bot + (r_top - r_bot) * (pz - zbot) / h - off)
                for px, py, pz in pts)
    rep.check(worst <= 2e-3, "%s: cone wall overcut by %.4f" % (label, worst))


def check_dp_slot(rep, case, args, opts, label):
    cx, cy, slen, wid, z, r1, r2, rot, dz, step, fin, f, fp, ff, d = args[:15]
    top = max(r1, r2)
    tr = case.tool / 2
    half_flat = max(0.0, (slen - wid) / 2)
    cs, sn = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    common_checks(rep, case, top, label)
    check_approach(rep, case, top, r1, label)
    check_passes(rep, case, r1, z, dz, label)
    pts = _all_feed_pts(case, r1 + 2 * TOL)
    rep.check(bool(pts), "%s: no cutting moves" % label)
    max_r = wid / 2 - tr
    worst = 0.0
    for px, py, _ in pts:
        dx, dy = px - cx, py - cy
        ux = abs(dx * cs + dy * sn)
        uy = abs(-dx * sn + dy * cs)
        d_caps = math.hypot(max(0.0, ux - half_flat), uy)
        worst = max(worst, d_caps - max_r)
    rep.check(worst <= 1e-3, "%s: slot path gouges capsule wall by %.4f" % (label, worst))
    # Winding & outward endcap coverage
    exp_s = -1 if int(d) == 1 else 1
    area = signed_area(polylines_at(case, z))
    if abs(area) > 1e-6:
        rep.check((area > 0) == (exp_s > 0), "%s: slot winding dir incorrect (area=%.4f)" % (label, area))
    if max_r > 0.01:
        max_ux = max(abs((px - cx) * cs + (py - cy) * sn) for px, py, _ in pts)
        rep.check(max_ux >= half_flat + max_r - 2e-3, "%s: slot endcaps not reached (max_ux=%.4f)" % (label, max_ux))
    bad = uncovered(
        case, z, tr,
        lambda x, y: math.hypot(max(0.0, abs((x - cx) * cs + (y - cy) * sn) - half_flat),
                                abs(-(x - cx) * sn + (y - cy) * cs)) <= wid * 0.5 - 0.004,
        (cx - slen, cy - slen, cx + slen, cy + slen),
    )
    rep.check(not bad, "%s: slot floor uncovered at Z=%.4f, e.g. %s" % (label, z, bad[:3]))


def check_dp_trochoid_slot(rep, case, args, opts, label):
    cx, cy, slen, wid, z, r1, r2, rot, dz, step, f, fp, d = args[:13]
    top = max(r1, r2)
    tr = case.tool / 2
    half_flat = max(0.0, (slen - wid) / 2)
    cs, sn = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    common_checks(rep, case, top, label)
    check_approach(rep, case, top, r1, label)
    check_passes(rep, case, r1, z, dz, label)
    pts = _all_feed_pts(case, r1 + 2 * TOL)
    rep.check(bool(pts), "%s: no cutting moves" % label)
    max_r = wid / 2 - tr
    worst = max(math.hypot(max(0.0, abs((px - cx) * cs + (py - cy) * sn) - half_flat),
                           abs(-(px - cx) * sn + (py - cy) * cs)) - max_r for px, py, _ in pts)
    rep.check(worst <= 2e-3, "%s: trochoid loop exceeds slot wall by %.4f" % (label, worst))
    max_ux = max(abs((px - cx) * cs + (py - cy) * sn) for px, py, _ in pts)
    rep.check(max_ux >= half_flat + max_r - 2e-3, "%s: trochoid cleanup endcaps inward (max_ux=%.4f)" % (label, max_ux))
    bad = uncovered(
        case, z, tr,
        lambda x, y: math.hypot(max(0.0, abs((x - cx) * cs + (y - cy) * sn) - half_flat),
                                abs(-(x - cx) * sn + (y - cy) * cs)) <= wid * 0.5 - 0.004,
        (cx - slen, cy - slen, cx + slen, cy + slen),
    )
    rep.check(not bad, "%s: trochoid slot uncovered at Z=%.4f, e.g. %s" % (label, z, bad[:3]))


def check_dp_ellipse(rep, case, args, opts, label):
    cx, cy, lx, wy, z, r1, r2, rot, typ, dz, step, fin, f, fp, ff, d = args[:16]
    typ = int(typ)
    top = max(r1, r2)
    tr = case.tool / 2
    a, b = lx / 2, wy / 2
    cs, sn = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    common_checks(rep, case, top, label)
    check_approach(rep, case, top, r1, label)
    check_passes(rep, case, r1, z, dz, label)
    pts = _all_feed_pts(case, r1 + 2 * TOL)
    rep.check(bool(pts), "%s: no cutting moves" % label)
    if typ in (0, 1):
        ae, be = a - tr, b - tr
        worst = max(((px - cx) * cs + (py - cy) * sn) ** 2 / (ae * ae)
                    + (-(px - cx) * sn + (py - cy) * cs) ** 2 / (be * be) - 1.0 for px, py, _ in pts)
        rep.check(worst <= 5e-3, "%s: ellipse path leaves interior by %.4f" % (label, worst))
    else:
        esamp = [(a * math.cos(2.0 * math.pi * k / 180.0), b * math.sin(2.0 * math.pi * k / 180.0))
                 for k in range(180)]
        min_d = min(
            min(math.hypot(((px - cx) * cs + (py - cy) * sn) - ex,
                           (-(px - cx) * sn + (py - cy) * cs) - ey)
                for ex, ey in esamp)
            for px, py, _ in pts
        )
        rep.check(min_d >= tr - 2e-3, "%s: ellipse outside path gouges boss (min_d=%.4f < %.4f)" % (label, min_d, tr))


def _poly_sdf(px, py, cx, cy, fdia, sides, cr, rot):
    ri = fdia / 2
    ha = math.pi / sides
    d_c = (ri - cr) / math.cos(ha)
    ang = math.atan2(py - cy, px - cx) - math.radians(rot) - ha
    step_a = 2.0 * math.pi / sides
    ang = ((ang + 0.5 * step_a) % step_a) - 0.5 * step_a
    r_pt = math.hypot(px - cx, py - cy)
    rx = r_pt * math.cos(ang)
    ry = abs(r_pt * math.sin(ang))
    if cr > 1e-6 and (-(rx - d_c) * math.sin(ha) + ry * math.cos(ha)) <= 0.0:
        return math.hypot(rx - d_c, ry) - cr
    return rx * math.cos(ha) + ry * math.sin(ha) - ri


def check_dp_polygon(rep, case, args, opts, label):
    cx, cy, fdia, sides, cr, z, r1, r2, rot, typ, dz, step, fin, f, fp, ff, d = args[:17]
    typ = int(typ)
    sides = int(sides)
    top = max(r1, r2)
    tr = case.tool / 2
    common_checks(rep, case, top, label)
    check_approach(rep, case, top, r1, label)
    check_passes(rep, case, r1, z, dz, label)
    pts = _all_feed_pts(case, r1 + 2 * TOL)
    rep.check(bool(pts), "%s: no cutting moves" % label)
    bad = False
    for px, py, _ in pts:
        sd = _poly_sdf(px, py, cx, cy, fdia, sides, cr, rot)
        if typ in (0, 1) and sd > -tr + 2e-3:
            bad = True
            break
        if typ == 2 and sd < tr - 2e-3:
            bad = True
            break
    rep.check(not bad, "%s: polygon path violates flat boundary" % label)


def check_dp_keyway(rep, case, args, opts, label):
    sx, sy, slen, wid, z, r1, r2, rot, dz, fin, f, fp, ff, d = args[:14]
    top = max(r1, r2)
    tr = case.tool / 2
    cs, sn = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    common_checks(rep, case, top, label)
    check_approach(rep, case, top, r1, label)
    check_passes(rep, case, r1, z, dz, label)
    pts = _all_feed_pts(case, r1 + 2 * TOL)
    rep.check(bool(pts), "%s: no cutting moves" % label)
    lim_y = wid / 2 - tr
    worst_y = max(abs(-(px - sx) * sn + (py - sy) * cs) - lim_y for px, py, _ in pts)
    rep.check(worst_y <= 1e-3, "%s: keyway width excess %.4f" % (label, worst_y))
    max_u = max((px - sx) * cs + (py - sy) * sn for px, py, _ in pts)
    exp_u = slen - tr
    rep.check(max_u <= exp_u + 1e-3 and max_u >= exp_u - 1e-3,
              "%s: keyway end u=%.4f != expected %.4f" % (label, max_u, exp_u))


def check_dp_face_mill(rep, case, args, opts, label):
    cx, cy, w, h, z, r1, r2, rot, dz, step, over, fin, f, fp, ff = args[:15]
    top = max(r1, r2)
    common_checks(rep, case, top, label)
    check_approach(rep, case, top, r1, label)
    pts = _all_feed_pts(case, r1 + 2 * TOL)
    rep.check(bool(pts), "%s: no cutting moves" % label)
    mz = min(p[2] for p in pts)
    rep.check(near(mz, z), "%s: face mill final Z %.4f != %.4f" % (label, mz, z))


def check_dp_rect_boss(rep, case, args, opts, label):
    cx, cy, bw, bh, cr, sw, sh, z, r1, r2, rot, dz, step, fin, f, fp, ff, d = args[:18]
    top = max(r1, r2)
    tr = case.tool / 2
    cs, sn = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    common_checks(rep, case, top, label)
    check_approach(rep, case, top, r1, label)
    check_passes(rep, case, r1, z, dz, label)
    pts = _all_feed_pts(case, r1 + 2 * TOL)
    rep.check(bool(pts), "%s: no cutting moves" % label)
    worst = min(rrect_sdf((px - cx) * cs + (py - cy) * sn, -(px - cx) * sn + (py - cy) * cs, bw / 2, bh / 2, cr)
                for px, py, _ in pts)
    rep.check(worst >= tr - 1e-3, "%s: rect boss gouged (sdf %.4f < %.4f)" % (label, worst, tr))


def check_dp_circ_boss(rep, case, args, opts, label):
    cx, cy, bdia, sdia, z, r1, r2, dz, step, fin, f, fp, ff, d = args[:14]
    top = max(r1, r2)
    tr = case.tool / 2
    common_checks(rep, case, top, label)
    check_approach(rep, case, top, r1, label)
    check_passes(rep, case, r1, z, dz, label)
    pts = _all_feed_pts(case, r1 + 2 * TOL)
    rep.check(bool(pts), "%s: no cutting moves" % label)
    min_r = min(math.hypot(px - cx, py - cy) for px, py, _ in pts)
    rep.check(min_r >= bdia / 2 + tr - 1e-3, "%s: circ boss gouged (r %.4f < %.4f)" % (label, min_r, bdia / 2 + tr))


def check_dp_helix_bore(rep, case, args, opts, label):
    cx, cy, dia, z, r1, r2, pitch, fin, f, fp, ff, d = args[:12]
    top = max(r1, r2)
    tr = case.tool / 2
    common_checks(rep, case, top, label)
    check_approach(rep, case, top, r1, label)
    pts = _all_feed_pts(case, r1 + 2 * TOL)
    rep.check(bool(pts), "%s: no cutting moves" % label)
    rep.check(near(min(p[2] for p in pts), z), "%s: deepest Z %.4f != %.4f" % (label, min(p[2] for p in pts), z))
    max_r = max(math.hypot(px - cx, py - cy) for px, py, _ in pts)
    rep.check(max_r <= dia / 2 - tr + 1e-3, "%s: helix bore overcut (r %.4f > %.4f)" % (label, max_r, dia / 2 - tr))
    helices = [m for m in case.moves if m.kind == "arc" and not near(m.start[2], m.end[2])]
    rep.check(bool(helices), "%s: expected helical arc moves" % label)
    # a bore that is opened out: never deeper at once than half the cutter's diameter (or one turn, where that is more)
    core = max(math.hypot(px - cx, py - cy) for m in helices for px, py, _ in m.pts)
    if dia / 2 - tr - fin > core + 1e-3:
        levels = [r1] + sorted({round(p[2], 4) for p in pts if math.hypot(p[0] - cx, p[1] - cy) >= dia / 2 - tr - fin - 1e-3}, reverse=True)
        most = max(a - b for a, b in zip(levels, levels[1:]))
        rep.check(most <= max(0.5 * case.tool, pitch) + 1e-3, "%s: opened out %.4f deep at once" % (label, most))


def check_dp_thread_mill(rep, case, args, opts, label):
    cx, cy, mdia, pitch, z, r1, r2, mode, hand, passes, f, fp = args[:12]
    top = max(r1, r2)
    tr = case.tool / 2
    common_checks(rep, case, top, label)
    check_approach(rep, case, top, r1, label)
    pts = _all_feed_pts(case, r1 + 2 * TOL)
    rep.check(bool(pts), "%s: no cutting moves" % label)
    rep.check(near(min(p[2] for p in pts), z), "%s: thread Z %.4f != %.4f" % (label, min(p[2] for p in pts), z))
    r_minor = mdia / 2 - 0.6134 * pitch
    r_orb = (mdia / 2 - tr) if int(mode) == 0 else (r_minor + tr)
    helices = [m for m in case.moves if m.kind == "arc" and not near(m.start[2], m.end[2])]
    rep.check(bool(helices), "%s: expected helical thread milling arcs" % label)
    if int(mode) == 0:
        rep.check(max(math.hypot(p[0] - cx, p[1] - cy) for p in pts) <= r_orb + 1e-3,
                  "%s: internal thread orbit exceeds target" % label)
    else:
        at_cut = [math.hypot(p[0] - cx, p[1] - cy) for p in pts if p[2] < r1 - TOL]
        rep.check(bool(at_cut) and min(at_cut) >= r_orb - 1e-3, "%s: external thread orbit gouges minor dia" % label)


def check_dp_npt_thread_mill(rep, case, args, opts, label):
    cx, cy, mdia, pitch, ztop, z, r1, r2, taper, mode, hand, passes, spring, f, fp = args[:15]
    top = max(r1, r2)
    tr = case.tool / 2
    tan_t = math.tan(math.radians(taper))
    th_h = 0.800 * pitch
    common_checks(rep, case, top, label)
    check_approach(rep, case, top, r1, label)
    pts = _all_feed_pts(case, top + 2 * TOL)
    rep.check(bool(pts), "%s: no cutting moves" % label)
    rep.check(near(min(p[2] for p in pts), z), "%s: NPT bottom Z %.4f != %.4f" % (label, min(p[2] for p in pts), z))
    helix_pts = [p for p in pts if p[2] > z + 0.01 and p[2] < ztop - 0.01]
    rep.check(len(helix_pts) >= 20, "%s: expected conical helix feed moves" % label)
    if int(mode) == 0:
        # Internal NPT: radius increases linearly with Z (wider near ztop, narrower near z)
        low_r = max(math.hypot(p[0] - cx, p[1] - cy) for p in helix_pts if p[2] < (z + ztop) * 0.5)
        high_r = max(math.hypot(p[0] - cx, p[1] - cy) for p in helix_pts if p[2] > (z + ztop) * 0.5)
        rep.check(high_r > low_r + 1e-3, "%s: internal NPT taper did not widen toward top (low=%.4f high=%.4f)" % (label, low_r, high_r))
        r_top_orb = mdia / 2 - tr + tan_t * (0.5 * pitch)
        rep.check(max(math.hypot(p[0] - cx, p[1] - cy) for p in pts) <= r_top_orb + 2e-3,
                  "%s: internal NPT orbit exceeds tapered major envelope" % label)
    else:
        # External NPT: pipe widens going down toward bottom Z
        at_cut = [p for p in helix_pts if math.hypot(p[0] - cx, p[1] - cy) < (mdia / 2 + tan_t * (ztop - z) + tr + 0.05)]
        low_r = min(math.hypot(p[0] - cx, p[1] - cy) for p in at_cut if p[2] < (z + ztop) * 0.5)
        high_r = min(math.hypot(p[0] - cx, p[1] - cy) for p in at_cut if p[2] > (z + ztop) * 0.5)
        rep.check(low_r > high_r + 1e-3, "%s: external NPT taper did not widen toward bottom (low=%.4f high=%.4f)" % (label, low_r, high_r))
        r_min_top = mdia / 2 - th_h + tr - tan_t * (0.5 * pitch)
        rep.check(min(math.hypot(p[0] - cx, p[1] - cy) for p in at_cut) >= r_min_top - 2e-3,
                  "%s: external NPT orbit gouges minor dia" % label)


def _check_hole_pattern(rep, case, holes, hargs, label):
    bottoms = []
    z = hargs[0]
    for mv in case.moves:
        for p in mv.pts:
            if near(p[2], z) and (not bottoms or math.hypot(p[0] - bottoms[-1][0], p[1] - bottoms[-1][1]) > TOL):
                bottoms.append((p[0], p[1]))
    rep.check(len(bottoms) == len(holes), "%s: %d holes, expected %d" % (label, len(bottoms), len(holes)))
    for (bx, by), (hx, hy) in zip(bottoms, holes):
        rep.check(near(bx, hx) and near(by, hy), "%s: hole at %.4f %.4f != %.4f %.4f" % (label, bx, by, hx, hy))
    common_checks(rep, case, max(hargs[1], hargs[2]), label)


def check_dp_hole_line(rep, case, args, opts, label):
    sx, sy, dx, ang, n, skip = args[:6]
    hargs = list(args[6:16])
    ux, uy = math.cos(math.radians(ang)), math.sin(math.radians(ang))
    holes = [(sx + i * dx * ux, sy + i * dx * uy) for i in range(int(n)) if i + 1 != int(skip)]
    _check_hole_pattern(rep, case, holes, hargs, label)


def check_dp_hole_grid(rep, case, args, opts, label):
    sx, sy, dx, dy, nx, ny, rot, zig = args[:8]
    hargs = list(args[8:18])
    cr, sr = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    holes = []
    for iy in range(int(ny)):
        cols = range(int(nx) - 1, -1, -1) if (int(zig) == 1 and iy % 2 == 1) else range(int(nx))
        ly = iy * dy
        for col in cols:
            lx = col * dx
            holes.append((sx + lx * cr - ly * sr, sy + lx * sr + ly * cr))
    _check_hole_pattern(rep, case, holes, hargs, label)


def check_dp_chamfer(rep, case, args, opts, label):
    cx, cy, dia, cw, ang, tipd, ztop, r1, r2, mode, f, fp, d = args[:13]
    top = max(r1, r2)
    common_checks(rep, case, top, label)
    check_approach(rep, case, top, r1, label)
    pts = _all_feed_pts(case, r1 + 2 * TOL)
    rep.check(bool(pts), "%s: no chamfer moves" % label)
    if int(mode) == 1:
        circles = [m for m in case.moves if m.full_circle()]
        rep.check(bool(circles), "%s: boss chamfer expected full circle" % label)


def check_dp_tslot(rep, case, args, opts, label):
    x1, y1, x2, y2, wid, zbot, ztop, thk, r1, r2, entry, step, f, fp, ff = args[:15]
    top = max(r1, r2)
    tr = case.tool / 2
    common_checks(rep, case, top, label)
    check_approach(rep, case, top, r1, label)
    pts = _all_feed_pts(case, r1 + 2 * TOL)
    rep.check(bool(pts), "%s: no tslot cuts" % label)
    mz = min(p[2] for p in pts)
    rep.check(near(mz, zbot), "%s: tslot floor %.4f != %.4f" % (label, mz, zbot))
    slen = math.hypot(x2 - x1, y2 - y1)
    ux, uy = (x2 - x1) / slen, (y2 - y1) / slen
    ex, ey = x1 - entry * ux, y1 - entry * uy
    for m in case.moves:
        if m.end[2] > m.start[2] + TOL and m.start[2] < ztop + TOL:
            rep.check(math.hypot(m.start[0] - ex, m.start[1] - ey) <= 1e-3,
                      "%s: vertical retract inside undercut at %s" % (label, m.start))


CHECKS = {
    "dp_probe": check_dp_probe,
    "dp_cavity_rect": check_dp_cavity_rect,
    "dp_cavity_hemi": check_dp_cavity_hemi,
    "dp_cavity_toroid": check_dp_cavity_toroid,
    "dp_cavity_swept": check_dp_cavity_swept,
    "dp_frame": check_dp_frame,
    "dp_circle": check_dp_circle,
    "dp_hole": check_dp_hole,
    "dp_bolt_circle": check_dp_bolt_circle,
    "dp_oval_bowl": check_dp_oval_bowl,
    "dp_stadium_bowl": check_dp_stadium_bowl,
    "dp_dish_sphere": check_dp_dish_sphere,
    "dp_cone_bore": check_dp_cone_bore,
    "dp_slot": check_dp_slot,
    "dp_trochoid_slot": check_dp_trochoid_slot,
    "dp_ellipse": check_dp_ellipse,
    "dp_polygon": check_dp_polygon,
    "dp_keyway": check_dp_keyway,
    "dp_face_mill": check_dp_face_mill,
    "dp_rect_boss": check_dp_rect_boss,
    "dp_circ_boss": check_dp_circ_boss,
    "dp_helix_bore": check_dp_helix_bore,
    "dp_thread_mill": check_dp_thread_mill,
    "dp_npt_thread_mill": check_dp_npt_thread_mill,
    "dp_hole_line": check_dp_hole_line,
    "dp_hole_grid": check_dp_hole_grid,
    "dp_chamfer": check_dp_chamfer,
    "dp_tslot": check_dp_tslot,
}


def tools_option(lines):
    """`(check_ngc: tools=FILE)` in a test program's preamble: run it with that tool table."""
    for ln in lines:
        m = re.search(r"\(check_ngc:\s*tools=(\S+?)\)", ln)
        if m:
            p = os.path.join(str(folders.REPO / "tests/linuxcnc/subroutines"), m.group(1))
            return ["--tools", to_wsl(p) if os.name == "nt" else p]
    return []


def run_valid(path, rep):
    pre, cases_src = parse_source(path)
    rc, out, err = run_rs274(path, tools_option(pre))
    name = os.path.basename(path)
    if not rep.check(rc == 0, "%s: rs274 exit %d\n%s" % (name, rc, err.strip())):
        return
    cases = {c.name: c for c in parse_canon(out)}
    for cname, opts, sub, args, block in cases_src:
        if cname == "end":
            continue
        label = "%s:%s" % (name, cname)
        case = cases.get(cname)
        if not rep.check(case is not None, "%s: case not in the output" % label):
            continue
        if sub is None:
            continue
        fn = CHECKS.get(sub)
        if fn is None:
            rep.check(False, "%s: no checker for %s" % (label, sub))
            continue
        n0 = len(rep.fails)
        try:
            fn(rep, case, args, opts, label)
        except Exception as exc:     # a broken toolpath must fail the case, not stop the checker
            rep.check(False, "%s: checker error %s: %s" % (label, type(exc).__name__, exc))
        if VERBOSE:
            print("  %-40s %s" % (label, "ok" if len(rep.fails) == n0 else "FAIL"))
    # post-case DEBUG messages written by the program (e.g. restored modes)
    for c in cases.values():
        for msg in c.messages:
            m = re.match(r"modes after plane=([\d.]+) absolute=([\d.]+)", msg)
            if m:
                rep.check(float(m.group(1)) == 180 and float(m.group(2)) == 0,
                          "%s:%s: caller modes not restored (%s)" % (name, c.name, msg))


def run_aborts(path, rep):
    pre, cases_src = parse_source(path)
    name = os.path.basename(path)
    for cname, opts, sub, args, block in cases_src:
        label = "%s:%s" % (name, cname)
        with tempfile.NamedTemporaryFile("w", suffix=".ngc", delete=False, newline="\n") as fh:
            fh.write("\n".join(pre + block + ["M2", ""]))
            tmp = fh.name
        extra = ["--tools", to_wsl(os.path.join(str(folders.REPO / "tests/linuxcnc/subroutines"), opts["tools"])) if os.name == "nt"
                 else os.path.join(str(folders.REPO / "tests/linuxcnc/subroutines"), opts["tools"])] if "tools" in opts else []
        try:
            rc, out, err = run_rs274(tmp, extra)
        finally:
            os.unlink(tmp)
        ok = rep.check(rc == 1 and "dp_" in err, "%s: expected an abort from %s, got exit %d: %s"
                       % (label, sub, rc, err.strip()[:300]))
        if ok and "expect" in opts:
            rep.check(opts["expect"].replace("_", " ") in err, "%s: abort message lacks '%s': %s"
                      % (label, opts["expect"], err.strip()[:300]))
        case = [c for c in parse_canon(out) if c.name == cname]
        if case:
            rep.check(not any(not m.is_null() for m in case[0].moves), "%s: moved before aborting" % label)
        if VERBOSE:
            print("  %-40s %s" % (label, "ok" if ok else "FAIL"))


# ---------------------------------------------------------------------------------------------
# static checks of linuxcnc/subroutines/dp_*.ngc against the spec's conventions

ALLOWED_G = {"0", "1", "2", "3", "4", "17", "18", "19", "40", "80", "90", "91", "90.1", "91.1", "33.1", "38.2", "10"}
ALLOWED_M = {"3", "4", "5", "19"}
WORDS = {  # o-word keywords, functions and operators the browser engine implements
    "sub", "endsub", "call", "return", "if", "elseif", "else", "endif", "while", "endwhile", "do",
    "repeat", "endrepeat", "break", "continue",
    "sin", "cos", "tan", "asin", "acos", "atan", "sqrt", "abs", "fix", "fup", "round", "exists",
    "and", "or", "eq", "ne", "lt", "le", "gt", "ge",
}
NUMBERED = {str(n) for n in range(1, 31)} | {"5410", "5061", "5062", "5063"}
# predefined named parameters read by the subroutines (the spec names _absolute, _incremental,
# _rpm; the others are needed by rules it states: current Z/XY on entry, plane, units)
PREDEFINED = {"_absolute", "_incremental", "_plane", "_rpm", "_x", "_y", "_z", "_metric", "_metric_machine"}
HEADER_RE = re.compile(r"^#<(\w+)> = #(\d+) \(=(\S+) ([^()]+)\)$")


def lint_ngc(rep):
    ngc_dir = str(folders.REPO / "linuxcnc/subroutines")
    for fn in sorted(os.listdir(ngc_dir)):
        if not fn.endswith(".ngc"):
            continue
        name = fn[:-4]
        label = "linuxcnc/subroutines/" + fn
        with open(os.path.join(str(folders.REPO / "linuxcnc/subroutines"), fn), "rb") as fh:
            raw = fh.read()
        rep.check(b"\r" not in raw, "%s: CR line endings" % label)
        lines = raw.decode("utf-8").split("\n")
        if lines and lines[-1] == "":
            lines.pop()
        rep.check(re.match(r"^\(info: .+\)$", lines[0]) is not None, "%s: first line is not (info: ...)" % label)
        rep.check(lines[1].strip().lower() == "o<%s> sub" % name, "%s: line 2 is not o<%s> sub" % (label, name))
        n = 0
        for ln in lines[2:]:
            m = HEADER_RE.match(ln)
            if not m:
                break
            n += 1
            rep.check(int(m.group(2)) == n, "%s: parameter #%s out of order (expected #%d)" % (label, m.group(2), n))
            try:
                float(m.group(3))
            except ValueError:
                rep.check(False, "%s: default %r is not a number" % (label, m.group(3)))
        rep.check(1 <= n <= 30, "%s: %d NGCGUI parameter lines" % (label, n))
        code = [re.sub(r"\([^)]*\)", "", ln).strip() for ln in lines]
        body = [c for c in code if c]
        rep.check(body and body[-1].lower() == "o<%s> endsub" % name, "%s: does not end with o<%s> endsub" % (label, name))
        rep.check(sum(1 for c in body if re.match(r"o<\w+>\s+sub\b", c, re.I)) == 1, "%s: more than one sub" % label)
        for i, ln in enumerate(lines, 1):
            rep.check(len(ln) <= 255, "%s:%d: line longer than 255 characters" % (label, i))
            c = code[i - 1]
            if not c:
                continue
            for p in re.findall(r"#<(\w+)>", c):
                if p.startswith("_"):
                    rep.check(p.lower() in PREDEFINED or p.lower().startswith("_dp_"),
                              "%s:%d: predefined parameter #<%s> outside the engine subset" % (label, i, p))
            bare = re.sub(r"#<\w+>", " ", c)
            bare = re.sub(r"^o(<\w+>|\d+)\s*", " ", bare, flags=re.I)
            for p in re.findall(r"#(\d+)", bare):
                rep.check(p in NUMBERED, "%s:%d: parameter #%s outside the engine subset" % (label, i, p))
            for g in re.findall(r"(?<![A-Za-z])G\s*(\d+(?:\.\d+)?)", bare, re.I):
                rep.check(g in ALLOWED_G, "%s:%d: G%s outside the engine subset" % (label, i, g))
                if g in ("20", "21"):
                    rep.check(False, "%s:%d: G20/G21 inside a subroutine" % (label, i))
            for mw in re.findall(r"(?<![A-Za-z])M\s*(\d+)", bare, re.I):
                rep.check(mw in ALLOWED_M, "%s:%d: M%s outside the engine subset" % (label, i, mw))
            if re.search(r"(?<![A-Za-z])G\s*10\b", bare, re.I):
                rep.check(re.search(r"\bL\s*20\b", bare, re.I) is not None, "%s:%d: G10 other than L20" % (label, i))
            for wd in re.findall(r"[A-Za-z]{2,}", re.sub(r"(?<![A-Za-z])[A-Za-z]\s*[-+\d.\[#]", " ", bare + " ")):
                rep.check(wd.lower() in WORDS, "%s:%d: '%s' is not in the engine subset" % (label, i, wd))
            rep.check("%" not in c, "%s:%d: %% in a subroutine" % (label, i))


def main(argv):
    global VERBOSE
    filters = [a for a in argv if not a.startswith("-")]
    VERBOSE = "-v" in argv
    files = sorted(f for f in os.listdir(HERE) if f.startswith("test_") and f.endswith(".ngc"))
    if filters:
        files = [f for f in files if any(s in f for s in filters)]
    rep = Report()
    if not filters or "lint" in filters:
        n0 = len(rep.fails)
        lint_ngc(rep)
        print("%-34s %s" % ("linuxcnc/subroutines/*.ngc conventions", "ok" if len(rep.fails) == n0 else "FAILED (%d)" % (len(rep.fails) - n0)))
    for f in files:
        path = os.path.join(str(folders.REPO / "tests/linuxcnc/subroutines"), f)
        n0 = len(rep.fails)
        if f.endswith("_aborts.ngc"):
            run_aborts(path, rep)
        else:
            run_valid(path, rep)
        print("%-34s %s" % (f, "ok" if len(rep.fails) == n0 else "FAILED (%d)" % (len(rep.fails) - n0)))
    for msg in rep.fails:
        print("FAIL " + msg)
    print("%d checks, %d failed" % (rep.count, len(rep.fails)))
    return 1 if rep.fails else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
