"""Accurate LinuxCNC G-code & ConvoMill preview parser and CRT/3D view projection.

Fixes G91.1 (incremental I/J arc centers) vs G91 (incremental XYZ motion),
supports G90.1/G91.1 + G17/G18/G19 + R-word arcs, matches `linuxcnc/subroutines/dp_frame.ngc`
and `linuxcnc/subroutines/dp_circle.ngc` parameter order, and aligns the CRT ISO projection with
LinuxCNC Gremlin's mill-front camera (`lat=-60`, `lon=335`).
"""
from __future__ import annotations

import ast
import math
import operator
import os
import re
import shlex
import sys
from pathlib import Path

import folders
TRANSLATOR_DIR = folders.REPO / "translator"


from dp_model import Segment  # noqa: E402
from dp_to_gcode import Options, translate  # noqa: E402


class PreviewSegment(Segment):
    """Segment normalized to inches by `parse_gcode_segments`."""

    units: str = "inch"
    finish_ipm: float = 0.0
    is_machine: bool = False
    start_mach: tuple[bool, bool, bool] | None = None
    end_mach: tuple[bool, bool, bool] | None = None


def parse_dp_sidecar_args(path: Path) -> tuple[str | None, dict[int, tuple[float, float, float]]]:
    """Parse optional sidecar `foo.args` for `--units` and `--offset E<n>=x,y,z`."""
    arg_path = path.with_suffix(".args")
    if not arg_path.is_file():
        return None, {}
    try:
        raw = arg_path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return None, {}
    try:
        tokens = shlex.split(raw)
    except ValueError:
        tokens = raw.split()
    unit_override: str | None = None
    extra_offsets: dict[int, tuple[float, float, float]] = {}

    def _parse_offset(spec: str) -> None:
        m = re.match(r"^\s*E?(\d+)\s*=\s*(.+)$", spec, re.IGNORECASE)
        if not m:
            return
        try:
            vals = [float(v) for v in m.group(2).split(",") if v.strip()]
            if 1 <= len(vals) <= 3:
                padded = (vals + [0.0, 0.0, 0.0])[:3]
                extra_offsets[int(m.group(1))] = (padded[0], padded[1], padded[2])
        except ValueError:
            pass

    i = 0
    while i < len(tokens):
        tok = tokens[i]
        low = tok.lower()
        if low == "--units" and i + 1 < len(tokens):
            u = tokens[i + 1].lower()
            if u in ("mm", "inch"):
                unit_override = u
            i += 2
            continue
        if low.startswith("--units="):
            u = tok.split("=", 1)[1].lower()
            if u in ("mm", "inch"):
                unit_override = u
            i += 1
            continue
        if low == "--offset" and i + 1 < len(tokens):
            _parse_offset(tokens[i + 1])
            i += 2
            continue
        if low.startswith("--offset="):
            _parse_offset(tok.split("=", 1)[1])
            i += 1
            continue
        i += 1
    return unit_override, extra_offsets


def _seg(
    x0: float,
    y0: float,
    z0: float,
    x1: float,
    y1: float,
    z1: float,
    kind: str,
    line: int,
    *,
    is_machine: bool = False,
    start_mach: tuple[bool, bool, bool] | None = None,
    end_mach: tuple[bool, bool, bool] | None = None,
) -> PreviewSegment:
    sm = (bool(is_machine), bool(is_machine), bool(is_machine)) if start_mach is None else start_mach
    em = (bool(is_machine), bool(is_machine), bool(is_machine)) if end_mach is None else end_mach
    seg = PreviewSegment(x0, y0, z0, x1, y1, z1, kind, line)
    seg.start_mach = sm
    seg.end_mach = em
    seg.is_machine = bool(is_machine or any(sm) or any(em))
    return seg


def _seg_mach_flags(seg: Segment) -> tuple[tuple[bool, bool, bool], tuple[bool, bool, bool]]:
    sm = getattr(seg, "start_mach", None)
    em = getattr(seg, "end_mach", None)
    if sm is not None and em is not None:
        return sm, em
    m = bool(getattr(seg, "is_machine", False))
    flags = (m, m, m)
    return flags, flags


def segment_in_work_space(
    seg: Segment, work_off: tuple[float, float, float]
) -> tuple[float, float, float, float, float, float]:
    """Return segment endpoints expressed in active work coordinates."""
    if not getattr(seg, "is_machine", False):
        return (seg.x0, seg.y0, seg.z0, seg.x1, seg.y1, seg.z1)
    sm, em = _seg_mach_flags(seg)
    ox, oy, oz = work_off
    return (
        seg.x0 - ox if sm[0] else seg.x0,
        seg.y0 - oy if sm[1] else seg.y0,
        seg.z0 - oz if sm[2] else seg.z0,
        seg.x1 - ox if em[0] else seg.x1,
        seg.y1 - oy if em[1] else seg.y1,
        seg.z1 - oz if em[2] else seg.z1,
    )


def segment_in_machine_space(
    seg: Segment, work_off: tuple[float, float, float], scale: float = 1.0
) -> tuple[float, float, float, float, float, float]:
    """Return segment endpoints in machine coordinates (applying `scale` before `work_off`)."""
    if not getattr(seg, "is_machine", False):
        ox, oy, oz = work_off
        return (
            seg.x0 * scale + ox,
            seg.y0 * scale + oy,
            seg.z0 * scale + oz,
            seg.x1 * scale + ox,
            seg.y1 * scale + oy,
            seg.z1 * scale + oz,
        )
    sm, em = _seg_mach_flags(seg)
    ox, oy, oz = work_off
    return (
        seg.x0 * scale + (0.0 if sm[0] else ox),
        seg.y0 * scale + (0.0 if sm[1] else oy),
        seg.z0 * scale + (0.0 if sm[2] else oz),
        seg.x1 * scale + (0.0 if em[0] else ox),
        seg.y1 * scale + (0.0 if em[1] else oy),
        seg.z1 * scale + (0.0 if em[2] else oz),
    )


_SHORT_MOVE_RE = re.compile(r"(G1 ?)?(?=.)(?:X(-?\d*\.?\d+) ?)?(?:Y(-?\d*\.?\d+) ?)?(?:Z(-?\d*\.?\d+))?")
_WORD_RE = re.compile(r"([A-Za-z])\s*([+-]?(?:\d+\.?\d*|\.\d+))")
_OCALL_RE = re.compile(r"o<\s*(dp_[a-z0-9_]+)\s*>\s*call(.*)", re.I)
_OSUB_DEF_RE = re.compile(r"^o(?:\d+|<[^>]+>)\s+sub\b", re.I)
_OENDSUB_RE = re.compile(r"^o(?:\d+|<[^>]+>)\s+endsub\b", re.I)
_PARAM_RE = re.compile(r"\[([^\]]+)\]")
_COMMENT_RE = re.compile(r"\([^)]*\)")
_PARAM_VAR_RE = re.compile(r"#(\d+)")

_BIN_OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
}
_UNARY_OPS = {
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
}


def _eval_ast_num(node: ast.AST) -> float:
    if isinstance(node, ast.Expression):
        return _eval_ast_num(node.body)
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return float(node.value)
    if isinstance(node, ast.BinOp) and type(node.op) in _BIN_OPS:
        lhs = _eval_ast_num(node.left)
        rhs = _eval_ast_num(node.right)
        if isinstance(node.op, ast.Div) and abs(rhs) < 1e-12:
            return 0.0
        return float(_BIN_OPS[type(node.op)](lhs, rhs))
    if isinstance(node, ast.UnaryOp) and type(node.op) in _UNARY_OPS:
        return float(_UNARY_OPS[type(node.op)](_eval_ast_num(node.operand)))
    raise ValueError("Unsupported AST node")


def _eval_ngc_arg(expr: str, tool_dia: float = 0.25) -> float:
    """Safely evaluate a numeric or bracket RS274NGC argument expression."""
    s = expr.strip()
    try:
        return float(s)
    except ValueError:
        pass
    sub = _PARAM_VAR_RE.sub(
        lambda m: f"({tool_dia})" if m.group(1) == "5410" else "(0.0)",
        s,
    )
    tree = ast.parse(sub, mode="eval")
    return _eval_ast_num(tree)


def _rotate_pt(px: float, py: float, cx: float, cy: float, cos_a: float, sin_a: float) -> tuple[float, float]:
    dx, dy = px - cx, py - cy
    return cx + dx * cos_a - dy * sin_a, cy + dx * sin_a + dy * cos_a


def _offset_segs(
    segs: list[Segment], dx: float, dy: float, dz: float, scale: float = 1.0
) -> list[Segment]:
    if abs(scale - 1.0) < 1e-9 and abs(dx) < 1e-9 and abs(dy) < 1e-9 and abs(dz) < 1e-9:
        return [
            s if isinstance(s, PreviewSegment) else _seg(s.x0, s.y0, s.z0, s.x1, s.y1, s.z1, s.kind, s.line)
            for s in segs
        ]
    out: list[Segment] = []
    for s in segs:
        if getattr(s, "is_machine", False):
            sm, em = _seg_mach_flags(s)
            out.append(
                _seg(
                    s.x0 * scale + (0.0 if sm[0] else dx),
                    s.y0 * scale + (0.0 if sm[1] else dy),
                    s.z0 * scale + (0.0 if sm[2] else dz),
                    s.x1 * scale + (0.0 if em[0] else dx),
                    s.y1 * scale + (0.0 if em[1] else dy),
                    s.z1 * scale + (0.0 if em[2] else dz),
                    s.kind,
                    s.line,
                    is_machine=True,
                    start_mach=sm,
                    end_mach=em,
                )
            )
        else:
            moved = _seg(
                s.x0 * scale + dx,
                s.y0 * scale + dy,
                s.z0 * scale + dz,
                s.x1 * scale + dx,
                s.y1 * scale + dy,
                s.z1 * scale + dz,
                s.kind,
                s.line,
            )
            arc_c = getattr(s, "arc_c", None)
            moved.finish_ipm = getattr(s, "finish_ipm", 0.0) * scale
            if arc_c is not None:
                # the arc moves with its chord (a chord in machine coordinates keeps only its ends)
                moved.arc_c = (arc_c[0] * scale + dx, arc_c[1] * scale + dy)
                moved.arc_r = float(getattr(s, "arc_r", 0.0)) * scale
            out.append(moved)
    return out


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
    *,
    arc_abs: bool = False,
    r_word: float | None = None,
    turns: int = 1,
) -> list[Segment]:
    """Subdivide an arc or helical move in G17/G18/G19 into preview segments."""
    if plane == 18:
        # G18 (ZX): cyclic right-hand pair (u=Z, v=X), axis perpendicular is Y
        u0, v0, w0 = z0, x0, y0
        u1, v1, w1 = z1, x1, y1
        iu, iv = k, i
        def make_pt(u: float, v: float, w: float) -> tuple[float, float, float]:
            return v, w, u
    elif plane == 19:
        # G19 (YZ): cyclic right-hand pair (u=Y, v=Z), axis perpendicular is X
        u0, v0, w0 = y0, z0, x0
        u1, v1, w1 = y1, z1, x1
        iu, iv = j, k
        def make_pt(u: float, v: float, w: float) -> tuple[float, float, float]:
            return w, u, v
    else:
        # G17 (XY): cyclic right-hand pair (u=X, v=Y), axis perpendicular is Z
        u0, v0, w0 = x0, y0, z0
        u1, v1, w1 = x1, y1, z1
        iu, iv = i, j
        def make_pt(u: float, v: float, w: float) -> tuple[float, float, float]:
            return u, v, w

    if r_word is not None and abs(iu) < 1e-9 and abs(iv) < 1e-9:
        du = u1 - u0
        dv = v1 - v0
        chord = math.hypot(du, dv)
        if chord < 1e-6:
            return [_seg(x0, y0, z0, x1, y1, z1, "feed", line)]
        rr = abs(r_word)
        if rr < chord * 0.5:
            rr = chord * 0.5
        h = math.sqrt(max(0.0, rr * rr - (chord * 0.5) ** 2))
        nx_u = -dv / chord
        nx_v = du / chord
        # Left of chord is CCW minor arc center (cw=False, r_word>0 -> +1)
        side = 1.0 if ((not cw) ^ (r_word < 0.0)) else -1.0
        cu = 0.5 * (u0 + u1) + side * h * nx_u
        cv = 0.5 * (v0 + v1) + side * h * nx_v
    elif arc_abs:
        cu, cv = iu, iv
    else:
        cu, cv = u0 + iu, v0 + iv

    rad = math.hypot(u0 - cu, v0 - cv)
    if rad < 1e-6:
        return [_seg(x0, y0, z0, x1, y1, z1, "feed", line)]

    a0 = math.atan2(v0 - cv, u0 - cu)
    a1 = math.atan2(v1 - cv, u1 - cu)
    chord = math.hypot(u1 - u0, v1 - v0)
    if chord < max(1e-5, rad * 1e-6):
        da = -2.0 * math.pi if cw else 2.0 * math.pi
    else:
        da = a1 - a0
        if cw:
            while da >= 0:
                da -= 2.0 * math.pi
            if abs(da) < 1e-6:
                da = -2.0 * math.pi
        else:
            while da <= 0:
                da += 2.0 * math.pi
            if abs(da) < 1e-6:
                da = 2.0 * math.pi

    if turns > 1:
        da += (-2.0 * math.pi if cw else 2.0 * math.pi) * (int(turns) - 1)

    sag_tol = 0.0004
    step_ang = math.pi / 36.0  # <= 5 deg max
    if rad > sag_tol:
        step_ang = min(step_ang, 2.0 * math.acos(max(-1.0, min(1.0, 1.0 - sag_tol / rad))))
        step_ang = max(step_ang, math.pi / 90.0)  # cap at 180 segments/circle
    # (no fewer than four: from their points the page tells how tight it is. A program over curved faces has many thousands of short ones)
    n = min(4096, max(4, int(abs(da) / step_ang) + 1))
    segs: list[Segment] = []
    px, py, pz = x0, y0, z0
    for s in range(1, n + 1):
        t = s / n
        ang = a0 + da * t
        nu = cu + rad * math.cos(ang)
        nv = cv + rad * math.sin(ang)
        nw = w0 + (w1 - w0) * t
        nx, ny, nz = make_pt(nu, nv, nw)
        piece = _seg(px, py, pz, nx, ny, nz, "feed", line)
        if plane == 17:
            # the true arc this chord stands for (XY plane): the solid view can cut it exactly
            piece.arc_c = (cu, cv)
            piece.arc_r = rad
        segs.append(piece)
        px, py, pz = nx, ny, nz
    return segs


MOST_PECKS = 500
MOST_ROUNDS = 10000         # contours of a circle or a frame, in all its passes: each is drawn as LinuxCNC makes it. A pocket that needs more is milled for a day and longer; a slip of the keyboard (a pass a ten-thousandth deep) must not hold the page up
WIDEST_STEP = 0.85          # of the cutter's diameter: LinuxCNC's cycles go out from round to round no further, whatever is typed


def _own_feed(segs: list[Segment], since: int, args: list[float], place: int) -> None:
    """The feed moves from `since` on go at the feed the call gives at args[place] (down a slope, or the last round), not at the cycle's own; with none given, they keep the cycle's."""
    if len(args) > place and args[place] > 0:
        for s in segs[since:]:
            if s.kind == "feed":
                s.finish_ipm = args[place]


def _pecks(args: list[float], cyc: int, u: float) -> dict:
    """The peck of a dp_hole call for _emit_hole_plunge(); cyc: the place of its cycle among the arguments (feed, dwell, peck, clearance and chip break follow)"""
    more = [*args[cyc + 3:cyc + 6], 0.0, 0.0, 0.0]
    return {"peck": (more[0], more[1] or (0.02 if u < 2 else 0.5), more[2] != 0)}


def _emit_hole_plunge(
    segs: list[Segment],
    x0: float,
    y0: float,
    z0: float,
    hx: float,
    hy: float,
    hz: float,
    r1: float,
    r2: float,
    line: int,
    cyc: int = 1,
    peck: tuple[float, float, bool] = (0.0, 0.0, False),
) -> tuple[float, float, float]:
    """Emit rapid-approach + vertical plunge + rapid-retract matching linuxcnc/subroutines/dp_hole.ngc. peck, for cycle 3: (how deep each
    one goes, how far above the last bottom it is quick again, True: it only breaks the chip and does not come up)."""
    z_end = max(r1, r2)
    z_move = z0
    if z_move < z_end - 1e-6:
        segs.append(_seg(x0, y0, z_move, x0, y0, z_end, "rapid", line))
        z_move = z_end
    if abs(hx - x0) > 1e-6 or abs(hy - y0) > 1e-6:
        segs.append(_seg(x0, y0, z_move, hx, hy, z_move, "rapid", line))
    if cyc == 0:
        return hx, hy, z_move
    if abs(r1 - z_move) > 1e-6:
        segs.append(_seg(hx, hy, z_move, hx, hy, r1, "rapid", line))
    if cyc == 3 and peck[0] > 1e-6:
        deep, clear, breaks = peck
        at = r1
        for i in range(1, min(MOST_PECKS, math.ceil((r1 - hz) / deep - 1e-4))):
            bottom, back = r1 - i * deep, min(r1, r1 - i * deep + clear)
            segs.append(_seg(hx, hy, at, hx, hy, bottom, "feed", line))
            if not breaks:
                segs.append(_seg(hx, hy, bottom, hx, hy, r1, "rapid", line))
            segs.append(_seg(hx, hy, bottom if breaks else r1, hx, hy, back, "rapid", line))
            at = back
        segs.append(_seg(hx, hy, at, hx, hy, hz, "feed", line))
    elif abs(hz - r1) > 1e-6:
        segs.append(_seg(hx, hy, r1, hx, hy, hz, "feed", line))
    if abs(z_end - hz) > 1e-6:
        if cyc == 5:
            segs.append(_seg(hx, hy, hz, hx, hy, z_end, "feed", line))
        elif cyc in (4, 8):
            r1_up = max(hz, min(r1, z_end))
            if r1_up > hz + 1e-6:
                segs.append(_seg(hx, hy, hz, hx, hy, r1_up, "feed", line))
            if z_end > r1_up + 1e-6:
                segs.append(_seg(hx, hy, r1_up, hx, hy, z_end, "rapid", line))
        else:
            segs.append(_seg(hx, hy, hz, hx, hy, z_end, "rapid", line))
    return hx, hy, z_end


def _emit_rect_loop(
    segs: list[Segment],
    cx: float,
    cy: float,
    hw: float,
    hh: float,
    cr: float,
    zp: float,
    rpt,
    cos_a: float,
    sin_a: float,
    line: int,
    *,
    start_corner: str = "right_mid",
    ccw: bool = True,
) -> tuple[float, float]:
    """Emit one closed (optionally corner-radiused) rectangle contour at Z=zp."""
    cr_eff = min(max(0.0, cr), hw, hh)
    if start_corner == "lower_left":
        if ccw:
            sx, sy = rpt(cx - hw + cr_eff, cy - hh)
            if cr_eff > 1e-4:
                waypoints = (
                    ("line", cx + hw - cr_eff, cy - hh, 0.0, 0.0),
                    ("arc", cx + hw, cy - hh + cr_eff, 0.0, cr_eff),
                    ("line", cx + hw, cy + hh - cr_eff, 0.0, 0.0),
                    ("arc", cx + hw - cr_eff, cy + hh, -cr_eff, 0.0),
                    ("line", cx - hw + cr_eff, cy + hh, 0.0, 0.0),
                    ("arc", cx - hw, cy + hh - cr_eff, 0.0, -cr_eff),
                    ("line", cx - hw, cy - hh + cr_eff, 0.0, 0.0),
                    ("arc", cx - hw + cr_eff, cy - hh, cr_eff, 0.0),
                )
            else:
                pts = (
                    rpt(cx + hw, cy - hh),
                    rpt(cx + hw, cy + hh),
                    rpt(cx - hw, cy + hh),
                    rpt(cx - hw, cy - hh),
                )
                px, py = sx, sy
                for tx, ty in pts:
                    if abs(tx - px) > 1e-6 or abs(ty - py) > 1e-6:
                        segs.append(_seg(px, py, zp, tx, ty, zp, "feed", line))
                    px, py = tx, ty
                return px, py
        else:
            sx, sy = rpt(cx - hw, cy - hh + cr_eff)
            if cr_eff > 1e-4:
                waypoints = (
                    ("line", cx - hw, cy + hh - cr_eff, 0.0, 0.0),
                    ("arc", cx - hw + cr_eff, cy + hh, cr_eff, 0.0),
                    ("line", cx + hw - cr_eff, cy + hh, 0.0, 0.0),
                    ("arc", cx + hw, cy + hh - cr_eff, 0.0, -cr_eff),
                    ("line", cx + hw, cy - hh + cr_eff, 0.0, 0.0),
                    ("arc", cx + hw - cr_eff, cy - hh, -cr_eff, 0.0),
                    ("line", cx - hw + cr_eff, cy - hh, 0.0, 0.0),
                    ("arc", cx - hw, cy - hh + cr_eff, 0.0, cr_eff),
                )
            else:
                pts = (
                    rpt(cx - hw, cy + hh),
                    rpt(cx + hw, cy + hh),
                    rpt(cx + hw, cy - hh),
                    rpt(cx - hw, cy - hh),
                )
                px, py = sx, sy
                for tx, ty in pts:
                    if abs(tx - px) > 1e-6 or abs(ty - py) > 1e-6:
                        segs.append(_seg(px, py, zp, tx, ty, zp, "feed", line))
                    px, py = tx, ty
                return px, py
        px, py = sx, sy
        for kind, raw_tx, raw_ty, raw_ci, raw_cj in waypoints:
            tx, ty = rpt(raw_tx, raw_ty)
            if kind == "line":
                if abs(tx - px) > 1e-6 or abs(ty - py) > 1e-6:
                    segs.append(_seg(px, py, zp, tx, ty, zp, "feed", line))
            else:
                ci = raw_ci * cos_a - raw_cj * sin_a
                cj = raw_ci * sin_a + raw_cj * cos_a
                segs.extend(_arc_segments(px, py, zp, tx, ty, zp, ci, cj, 0.0, 17, not ccw, line))
            px, py = tx, ty
        return px, py

    sx, sy = rpt(cx + hw, cy)
    if cr_eff > 1e-4:
        px, py = sx, sy
        waypoints = (
            ("line", cx + hw, cy + hh - cr_eff, 0.0, 0.0),
            ("arc", cx + hw - cr_eff, cy + hh, -cr_eff, 0.0),
            ("line", cx - hw + cr_eff, cy + hh, 0.0, 0.0),
            ("arc", cx - hw, cy + hh - cr_eff, 0.0, -cr_eff),
            ("line", cx - hw, cy - hh + cr_eff, 0.0, 0.0),
            ("arc", cx - hw + cr_eff, cy - hh, cr_eff, 0.0),
            ("line", cx + hw - cr_eff, cy - hh, 0.0, 0.0),
            ("arc", cx + hw, cy - hh + cr_eff, 0.0, cr_eff),
            ("line", cx + hw, cy, 0.0, 0.0),
        )
        for kind, raw_tx, raw_ty, raw_ci, raw_cj in waypoints:
            tx, ty = rpt(raw_tx, raw_ty)
            if kind == "line":
                if abs(tx - px) > 1e-6 or abs(ty - py) > 1e-6:
                    segs.append(_seg(px, py, zp, tx, ty, zp, "feed", line))
            else:
                ci = raw_ci * cos_a - raw_cj * sin_a
                cj = raw_ci * sin_a + raw_cj * cos_a
                segs.extend(_arc_segments(px, py, zp, tx, ty, zp, ci, cj, 0.0, 17, False, line))
            px, py = tx, ty
    else:
        pts = (
            rpt(cx + hw, cy + hh),
            rpt(cx - hw, cy + hh),
            rpt(cx - hw, cy - hh),
            rpt(cx + hw, cy - hh),
            (sx, sy),
        )
        px, py = sx, sy
        for tx, ty in pts:
            if abs(tx - px) > 1e-6 or abs(ty - py) > 1e-6:
                segs.append(_seg(px, py, zp, tx, ty, zp, "feed", line))
            px, py = tx, ty
    return sx, sy


def _rot_pt(cx: float, cy: float, lx: float, ly: float, ca: float, sa: float) -> tuple[float, float]:
    return cx + lx * ca - ly * sa, cy + lx * sa + ly * ca


def _emit_pts_path(segs: list[Segment], pts: list[tuple[float, float]], zp: float, line: int) -> tuple[float, float]:
    px, py = pts[0]
    for nx, ny in pts[1:]:
        if abs(nx - px) > 1e-6 or abs(ny - py) > 1e-6:
            segs.append(_seg(px, py, zp, nx, ny, zp, "feed", line))
        px, py = nx, ny
    return px, py


def _emit_full_circle(
    segs: list[Segment],
    px: float,
    py: float,
    cx: float,
    cy: float,
    rad: float,
    zp: float,
    cw: bool,
    line: int,
) -> tuple[float, float]:
    sx, sy = cx + rad, cy
    if abs(sx - px) > 1e-6 or abs(sy - py) > 1e-6:
        segs.append(_seg(px, py, zp, sx, sy, zp, "feed", line))
    segs.extend(_arc_segments(sx, sy, zp, sx, sy, zp, -rad, 0.0, 0.0, 17, cw, line))
    return sx, sy


def _emit_capsule_pass(
    segs: list[Segment],
    px: float,
    py: float,
    cx: float,
    cy: float,
    hl: float,
    rj: float,
    ca: float,
    sa: float,
    cw: bool,
    zp: float,
    line: int,
    near_end: bool = False,
) -> tuple[float, float]:
    """One round along a slot, from the far end of its first side; near_end: from that side's near end and back there, as the stadium bowl goes."""
    s_sign = -1.0 if cw else 1.0
    p1x, p1y = _rot_pt(cx, cy, hl, s_sign * rj, ca, sa)
    p2x, p2y = _rot_pt(cx, cy, -hl, s_sign * rj, ca, sa)
    p3x, p3y = _rot_pt(cx, cy, -hl, -s_sign * rj, ca, sa)
    p4x, p4y = _rot_pt(cx, cy, hl, -s_sign * rj, ca, sa)
    if near_end and hl > 1e-4:
        segs.append(_seg(px, py, zp, p1x, p1y, zp, "feed", line))
        px, py = p1x, p1y
    if abs(p2x - px) > 1e-6 or abs(p2y - py) > 1e-6:
        segs.append(_seg(px, py, zp, p2x, p2y, zp, "feed", line))
    c1i, c1j = s_sign * rj * sa, -s_sign * rj * ca
    segs.extend(_arc_segments(p2x, p2y, zp, p3x, p3y, zp, c1i, c1j, 0.0, 17, cw, line))
    if hl > 1e-4:
        segs.append(_seg(p3x, p3y, zp, p4x, p4y, zp, "feed", line))
    c2i, c2j = -s_sign * rj * sa, s_sign * rj * ca
    segs.extend(_arc_segments(p4x, p4y, zp, p1x, p1y, zp, c2i, c2j, 0.0, 17, cw, line))
    if near_end:
        return p1x, p1y
    if hl > 1e-4:
        segs.append(_seg(p1x, p1y, zp, p2x, p2y, zp, "feed", line))
    return p2x, p2y


def _preview_ext_subroutine(
    name: str,
    args: list[float],
    x0: float,
    y0: float,
    z0: float,
    line: int,
    default_step: float,
    tool_dia: float,
) -> tuple[list[Segment], float, float, float] | None:
    segs: list[Segment] = []
    u = default_step / 0.20 if default_step > 1e-6 else 1.0
    room = 25.0 if u > 2 else 1.0          # LinuxCNC's cycles stand clear of a wall by round figures: 0.05 in is 1.25 mm there
    eff_td = tool_dia if tool_dia > 1e-6 else 0.25 * u
    tr = 0.5 * eff_td

    if name == "dp_oval_bowl" and len(args) >= 7:
        cx, cy, ztop, zbot, lx, wy, dz = args[:7]
        step = min(WIDEST_STEP * eff_td, args[7] if len(args) > 7 and args[7] > 0 else 0.6 * tr)
        rot = args[8] if len(args) > 8 else 0.0
        r2 = max(ztop, args[11] if len(args) > 11 else ztop + 0.5 * u)
        cw = bool(int(round(args[12]))) if len(args) > 12 else False
        a, b, c = lx * 0.5, wy * 0.5, ztop - zbot
        min_ab = min(a, b)
        if min_ab <= tr or c <= 1e-6 or dz <= 1e-6:
            return segs, x0, y0, z0
        ca, sa = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        s_dir = -1.0 if cw else 1.0
        nl = max(1, math.ceil(c / dz - 1e-4))
        za = min(r2, ztop + dz)
        pz = z0
        if pz < r2 - 1e-6:
            segs.append(_seg(x0, y0, pz, x0, y0, r2, "rapid", line))
            pz = r2
        segs.append(_seg(x0, y0, pz, cx, cy, pz, "rapid", line))
        if abs(za - pz) > 1e-6:
            segs.append(_seg(cx, cy, pz, cx, cy, za, "rapid", line))
            pz = za
        nseg = 48
        for k in range(1, nl + 1):
            zt = ztop - c * k / nl
            zc = ztop - (zt + tr)
            segs.append(_seg(cx, cy, pz, cx, cy, zt, "feed", line))
            pz = zt
            s_lim = 1.0
            for ip in range(17):
                phi = math.radians(90.0 * ip / 16.0)
                drz, drr = tr * math.cos(phi), tr * math.sin(phi)
                zs = zc + drz
                if zs <= 0.0:
                    dlip = math.sqrt(max(0.0, tr * tr - zc * zc))
                    s_lim = min(s_lim, 1.0 - dlip / min_ab)
                elif zs >= c:
                    s_lim = 0.0
                else:
                    fac = math.sqrt(max(0.0, 1.0 - (zs / c) ** 2))
                    s_lim = min(s_lim, fac - drr / min_ab)
            if s_lim > 1e-4:
                rx, ry = a * s_lim, b * s_lim
                nr = max(1, math.ceil(max(rx, ry) / max(1e-4, step) - 1e-4))
                px, py = cx, cy
                for j in range(1, nr + 1):
                    rxj, ryj = rx * j / nr, ry * j / nr
                    pts = [_rot_pt(cx, cy, rxj * math.cos(s_dir * 2.0 * math.pi * m / nseg),
                                   ryj * math.sin(s_dir * 2.0 * math.pi * m / nseg), ca, sa)
                           for m in range(nseg + 1)]
                    segs.append(_seg(px, py, pz, pts[0][0], pts[0][1], pz, "feed", line))
                    px, py = _emit_pts_path(segs, pts, pz, line)
                segs.append(_seg(px, py, pz, cx, cy, pz, "feed", line))
        segs.append(_seg(cx, cy, pz, cx, cy, r2, "rapid", line))
        return segs, cx, cy, r2

    if name == "dp_stadium_bowl" and len(args) >= 7:
        cx, cy, ztop, zbot, slen, wid, dz = args[:7]
        step = min(WIDEST_STEP * eff_td, args[7] if len(args) > 7 and args[7] > 0 else 0.6 * tr)
        rot = args[8] if len(args) > 8 else 0.0
        r2 = max(ztop, args[11] if len(args) > 11 else ztop + 0.5 * u)
        cw = bool(int(round(args[12]))) if len(args) > 12 else False
        rad, depth = wid * 0.5, ztop - zbot
        if rad <= tr or depth <= 1e-6 or dz <= 1e-6:
            return segs, x0, y0, z0
        ca, sa = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        hl = max(0.0, (slen - wid) * 0.5)
        rs = (rad * rad + depth * depth) / (2.0 * depth)
        zsc, rc = zbot + rs, rs - tr
        nl = max(1, math.ceil(depth / dz - 1e-4))
        za = min(r2, ztop + dz)
        pz = z0
        if pz < r2 - 1e-6:
            segs.append(_seg(x0, y0, pz, x0, y0, r2, "rapid", line))
            pz = r2
        segs.append(_seg(x0, y0, pz, cx, cy, pz, "rapid", line))
        segs.append(_seg(cx, cy, pz, cx, cy, za, "rapid", line))
        pz = za
        for k in range(1, nl + 1):
            zt = ztop - depth * k / nl
            zc = zt + tr
            e = zsc - zc
            rw = 0.0
            if zt > ztop - tr + 1e-4:
                dlip = tr * tr - (zc - ztop) ** 2
                rw = rad - math.sqrt(dlip) if dlip > 0 else rad
            if rc * rc > e * e:
                r_sph = math.sqrt(rc * rc - e * e)
                if zt <= ztop - tr or r_sph < rw:
                    rw = r_sph
            else:
                rw = 0.0
            segs.append(_seg(cx, cy, pz, cx, cy, zt, "feed", line))
            pz = zt
            px, py = cx, cy
            if hl > 1e-4:
                sx0, sy0 = _rot_pt(cx, cy, -hl, 0.0, ca, sa)
                sx1, sy1 = _rot_pt(cx, cy, hl, 0.0, ca, sa)
                segs.append(_seg(px, py, pz, sx0, sy0, pz, "feed", line))
                segs.append(_seg(sx0, sy0, pz, sx1, sy1, pz, "feed", line))
                segs.append(_seg(sx1, sy1, pz, cx, cy, pz, "feed", line))
            if rw > 1e-4:
                nr = max(1, math.ceil(rw / max(1e-4, step) - 1e-4))
                for j in range(1, nr + 1):
                    px, py = _emit_capsule_pass(segs, px, py, cx, cy, hl, rw * j / nr, ca, sa, cw, pz, line, near_end=True)
                segs.append(_seg(px, py, pz, cx, cy, pz, "feed", line))
        segs.append(_seg(cx, cy, pz, cx, cy, r2, "rapid", line))
        return segs, cx, cy, r2

    if name == "dp_dish_sphere" and len(args) >= 6:
        cx, cy, ztop, zbot, dia, dz = args[:6]
        step = args[6] if len(args) > 6 and args[6] > 0 else 0.6 * tr
        mode = int(round(args[7])) if len(args) > 7 else 0
        r2 = max(ztop, args[10] if len(args) > 10 else ztop + 0.5 * u)
        cw = bool(int(round(args[11]))) if len(args) > 11 else False
        r_open, h = dia * 0.5, ztop - zbot
        if r_open <= 1e-6 or h <= 1e-6 or dz <= 1e-6:
            return segs, x0, y0, z0
        rs = (r_open * r_open + h * h) / (2.0 * h)
        nl = max(1, math.ceil(h / dz - 1e-4))
        za = min(r2, ztop + dz)
        pz = z0
        if pz < r2 - 1e-6:
            segs.append(_seg(x0, y0, pz, x0, y0, r2, "rapid", line))
            pz = r2
        if mode == 0:
            rc, zsc = rs - tr, zbot + rs
            segs.append(_seg(x0, y0, pz, cx, cy, pz, "rapid", line))
            segs.append(_seg(cx, cy, pz, cx, cy, za, "rapid", line))
            pz = za
            for k in range(1, nl + 1):
                zt = ztop - h * k / nl
                zc = zt + tr
                e = zsc - zc
                rh = 0.0
                if zt > ztop - tr + 1e-4:
                    dl = tr * tr - (zc - ztop) ** 2
                    rh = r_open - math.sqrt(dl) if dl > 0 else r_open
                if rc * rc > e * e:
                    rsp = math.sqrt(rc * rc - e * e)
                    if zt <= ztop - tr or rsp < rh:
                        rh = rsp
                else:
                    rh = 0.0
                segs.append(_seg(cx, cy, pz, cx, cy, zt, "feed", line))
                pz = zt
                if rh > 1e-4:
                    nr = max(1, math.ceil(rh / max(1e-4, step) - 1e-4))
                    px, py = cx, cy
                    for j in range(1, nr + 1):
                        px, py = _emit_full_circle(segs, px, py, cx, cy, rh * j / nr, pz, cw, line)
                    segs.append(_seg(px, py, pz, cx, cy, pz, "feed", line))
            segs.append(_seg(cx, cy, pz, cx, cy, r2, "rapid", line))
            return segs, cx, cy, r2
        rc, zsc, rout = rs + tr, ztop - rs, r_open + tr
        segs.append(_seg(x0, y0, pz, cx + rout, cy, pz, "rapid", line))
        segs.append(_seg(cx + rout, cy, pz, cx + rout, cy, za, "rapid", line))
        pz = za
        px = cx + rout
        for k in range(1, nl + 1):
            zt = ztop - h * k / nl
            e = (zt + tr) - zsc
            r_in = math.sqrt(rc * rc - e * e) if rc * rc > e * e else 0.0
            segs.append(_seg(px, cy, pz, cx + rout, cy, zt, "feed", line))
            pz, px = zt, cx + rout
            if r_in < rout:
                nr = max(1, math.ceil((rout - r_in) / max(1e-4, step) - 1e-4))
                py = cy
                for j in range(nr + 1):
                    rj = max(0.001, rout - (rout - r_in) * j / nr)
                    px, py = _emit_full_circle(segs, px, py, cx, cy, rj, pz, cw, line)
                segs.append(_seg(px, py, pz, cx + rout, cy, pz, "feed", line))
                px = cx + rout
        segs.append(_seg(px, cy, pz, px, cy, r2, "rapid", line))
        segs.append(_seg(px, cy, r2, cx, cy, r2, "rapid", line))
        return segs, cx, cy, r2

    if name == "dp_cone_bore" and len(args) >= 7:
        cx, cy, ztop, zbot, tdia, bdia, dz = args[:7]
        step = min(WIDEST_STEP * eff_td, args[7] if len(args) > 7 and args[7] > 0 else 0.6 * tr)
        mode = int(round(args[8])) if len(args) > 8 else 1
        r2 = max(ztop, args[11] if len(args) > 11 else ztop + 0.5 * u)
        cw = bool(int(round(args[12]))) if len(args) > 12 else False
        rt, rb, h = tdia * 0.5, bdia * 0.5, ztop - zbot
        if h <= 1e-6 or dz <= 1e-6:
            return segs, x0, y0, z0
        dr = rt - rb
        extra = tr * (math.hypot(dr, h) - dr) / h if mode == 1 else tr
        nl = max(1, math.ceil(h / dz - 1e-4))
        za = min(r2, ztop + dz)
        pz = z0
        if pz < r2 - 1e-6:
            segs.append(_seg(x0, y0, pz, x0, y0, r2, "rapid", line))
            pz = r2
        segs.append(_seg(x0, y0, pz, cx, cy, pz, "rapid", line))
        segs.append(_seg(cx, cy, pz, cx, cy, za, "rapid", line))
        pz = za
        for k in range(1, nl + 1):
            zt = ztop - h * k / nl
            rcut = rt - dr * k / nl - extra
            segs.append(_seg(cx, cy, pz, cx, cy, zt, "feed", line))
            pz = zt
            if rcut > 1e-4:
                nr = max(1, math.ceil(rcut / max(1e-4, step) - 1e-4))
                px, py = cx, cy
                for j in range(1, nr + 1):
                    px, py = _emit_full_circle(segs, px, py, cx, cy, rcut * j / nr, pz, cw, line)
                segs.append(_seg(px, py, pz, cx, cy, pz, "feed", line))
        segs.append(_seg(cx, cy, pz, cx, cy, r2, "rapid", line))
        return segs, cx, cy, r2

    if name == "dp_slot" and len(args) >= 6:
        cx, cy, slen, wid, z, r1 = args[:6]
        r2 = args[6] if len(args) > 6 else r1
        rot = args[7] if len(args) > 7 else 0.0
        dz = args[8] if len(args) > 8 else 0.0
        step = min(WIDEST_STEP * eff_td, args[9] if len(args) > 9 and args[9] > 0 else 0.6 * eff_td)
        fin = args[10] if len(args) > 10 else 0.0
        cw = bool(int(round(args[14]))) if len(args) > 14 else False
        top = max(r1, r2)
        hl = max(0.0, (slen - wid) * 0.5)
        r_fin = max(0.0, wid * 0.5 - tr)
        r_rgh = max(0.0, r_fin - fin)
        ca, sa = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        nl = max(1, math.ceil((r1 - z) / dz - 1e-4)) if dz > 0 else 1
        sx0, sy0 = _rot_pt(cx, cy, -hl, 0.0, ca, sa)
        sx1, sy1 = _rot_pt(cx, cy, hl, 0.0, ca, sa)
        pz = z0
        if pz < top - 1e-6:
            segs.append(_seg(x0, y0, pz, x0, y0, top, "rapid", line))
            pz = top
        segs.append(_seg(x0, y0, pz, sx0, sy0, pz, "rapid", line))
        if top > r1 + 1e-6:
            segs.append(_seg(sx0, sy0, pz, sx0, sy0, r1, "rapid", line))
            pz = r1
        px, py = sx0, sy0
        for k in range(1, nl + 1):
            zp = r1 - (r1 - z) * k / nl
            segs.append(_seg(px, py, pz, sx1, sy1, zp, "feed", line))
            _own_feed(segs, len(segs) - 1, args, 12)           # (down along the slot)
            segs.append(_seg(sx1, sy1, zp, sx0, sy0, zp, "feed", line))
            pz, px, py = zp, sx0, sy0
            if r_rgh > 1e-4:
                nr = max(1, math.ceil(r_rgh / max(1e-4, step) - 1e-4))
                for j in range(1, nr + 1):
                    px, py = _emit_capsule_pass(segs, px, py, cx, cy, hl, r_rgh * j / nr, ca, sa, cw, pz, line)
                segs.append(_seg(px, py, pz, sx0, sy0, pz, "feed", line))
                px, py = sx0, sy0
        last = len(segs)
        if fin > 1e-4 and r_fin > 1e-4:
            px, py = _emit_capsule_pass(segs, px, py, cx, cy, hl, r_fin, ca, sa, cw, pz, line)
        segs.append(_seg(px, py, pz, cx, cy, pz, "feed", line))
        if fin > 1e-4 and r_fin > 1e-4:
            _own_feed(segs, last, args, 13)
        px, py = cx, cy
        segs.append(_seg(px, py, pz, px, py, top, "rapid", line))
        return segs, px, py, top

    if name == "dp_trochoid_slot" and len(args) >= 6:
        cx, cy, slen, wid, z, r1 = args[:6]
        r2 = args[6] if len(args) > 6 else r1
        rot = args[7] if len(args) > 7 else 0.0
        dz = args[8] if len(args) > 8 else 0.0
        step = args[9] if len(args) > 9 and args[9] > 0 else 0.2 * eff_td
        cw = bool(int(round(args[12]))) if len(args) > 12 else False
        top = max(r1, r2)
        hl = max(0.0, (slen - wid) * 0.5)
        r_loop = max(1e-3, wid * 0.5 - tr)
        ca, sa = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        nl = max(1, math.ceil((r1 - z) / dz - 1e-4)) if dz > 0 else 1
        sx0, sy0 = _rot_pt(cx, cy, -hl, 0.0, ca, sa)
        pz = z0
        if pz < top - 1e-6:
            segs.append(_seg(x0, y0, pz, x0, y0, top, "rapid", line))
            pz = top
        segs.append(_seg(x0, y0, pz, sx0, sy0, pz, "rapid", line))
        if top > r1 + 1e-6:
            segs.append(_seg(sx0, sy0, pz, sx0, sy0, r1, "rapid", line))
            pz = r1
        nt = max(1, math.ceil(2.0 * hl / max(1e-4, step) - 1e-4)) if hl > 1e-4 else 1
        px, py = sx0, sy0
        for k in range(1, nl + 1):
            zp = r1 - (r1 - z) * k / nl
            if k > 1:
                segs.append(_seg(px, py, pz, px, py, r1, "rapid", line))
                segs.append(_seg(px, py, r1, sx0, sy0, r1, "rapid", line))
                pz, px, py = r1, sx0, sy0
            segs.append(_seg(px, py, pz, sx0, sy0, zp, "feed", line))
            pz = zp
            for m in range(nt + 1):
                u_pos = -hl + (2.0 * hl * m / nt) if hl > 1e-4 else 0.0
                tcx, tcy = _rot_pt(cx, cy, u_pos, 0.0, ca, sa)
                fx, fy = _rot_pt(tcx, tcy, r_loop, 0.0, ca, sa)          # (each loop begins at the slot's far side)
                segs.append(_seg(px, py, pz, fx, fy, pz, "feed", line))
                segs.extend(_arc_segments(fx, fy, pz, fx, fy, pz, tcx - fx, tcy - fy, 0.0, 17, cw, line))
                px, py = fx, fy
            if hl > 1e-4:
                px, py = _emit_capsule_pass(segs, px, py, cx, cy, hl, r_loop, ca, sa, cw, pz, line)
            segs.append(_seg(px, py, pz, cx, cy, pz, "feed", line))
            px, py = cx, cy
        segs.append(_seg(px, py, pz, px, py, top, "rapid", line))
        return segs, px, py, top

    if name == "dp_ellipse" and len(args) >= 6:
        cx, cy, lx, wy, z, r1 = args[:6]
        r2 = args[6] if len(args) > 6 else r1
        rot = args[7] if len(args) > 7 else 0.0
        typ = int(round(args[8])) if len(args) > 8 else 0
        dz = args[9] if len(args) > 9 else 0.0
        step = min(WIDEST_STEP * eff_td, args[10] if len(args) > 10 and args[10] > 0 else 0.6 * eff_td)
        fin = args[11] if len(args) > 11 else 0.0
        cw = bool(int(round(args[15]))) if len(args) > 15 else False
        top = max(r1, r2)
        ca, sa = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        s_dir = -1.0 if cw else 1.0
        a, b = lx * 0.5, wy * 0.5
        min_h = max(1e-4, min(a, b))
        if typ == 2:
            sc_fin, sc_rgh = 1.0, 1.0
        else:
            sc_fin = max(0.001, 1.0 - tr / min_h)
            sc_rgh = max(0.0, 1.0 - (tr + fin) / min_h)
        ae_f, be_f = a * sc_fin, b * sc_fin
        ae_r, be_r = a * sc_rgh, b * sc_rgh
        nl = max(1, math.ceil((r1 - z) / dz - 1e-4)) if dz > 0 else 1

        def _ell_pt(ang_rad: float, off: float, scale_k: float) -> tuple[float, float]:
            ct, st = math.cos(ang_rad), math.sin(ang_rad)
            if typ == 2:
                dn = max(1e-6, math.hypot(b * ct, a * st))
                return _rot_pt(cx, cy, a * ct + off * (b * ct) / dn, b * st + off * (a * st) / dn, ca, sa)
            return _rot_pt(cx, cy, ae_r * scale_k * ct, be_r * scale_k * st, ca, sa)

        stx, sty = (cx, cy) if typ == 0 else _ell_pt(0.0, tr + fin, 1.0)
        pz = z0
        if pz < top - 1e-6:
            segs.append(_seg(x0, y0, pz, x0, y0, top, "rapid", line))
            pz = top
        segs.append(_seg(x0, y0, pz, stx, sty, pz, "rapid", line))
        if top > r1 + 1e-6:
            segs.append(_seg(stx, sty, pz, stx, sty, r1, "rapid", line))
            pz = r1
        px, py = stx, sty
        nseg = 48
        for k in range(1, nl + 1):
            zp = r1 - (r1 - z) * k / nl
            if typ == 0 and k > 1:
                segs.append(_seg(px, py, pz, px, py, r1, "rapid", line))
                segs.append(_seg(px, py, r1, cx, cy, r1, "rapid", line))
                px, py, pz = cx, cy, r1
            segs.append(_seg(px, py, pz, px, py, zp, "feed", line))
            pz = zp
            nr = max(1, math.ceil(max(ae_r, be_r) / max(1e-4, step) - 1e-4)) if typ == 0 else 1
            for j in range(1, nr + 1):
                sc = (j / nr) if typ == 0 else 1.0
                pts = [_ell_pt(s_dir * 2.0 * math.pi * m / nseg, tr + fin, sc) for m in range(nseg + 1)]
                if typ == 0:
                    segs.append(_seg(px, py, pz, pts[0][0], pts[0][1], pz, "feed", line))
                px, py = _emit_pts_path(segs, pts, pz, line)
            if typ == 0:
                segs.append(_seg(px, py, pz, cx, cy, pz, "feed", line))
                px, py = cx, cy
        last = len(segs)
        if fin > 1e-4:
            pts = ([_ell_pt(s_dir * 2.0 * math.pi * m / nseg, tr, 1.0) for m in range(nseg + 1)]
                   if typ == 2 else
                   [_rot_pt(cx, cy, ae_f * math.cos(s_dir * 2.0 * math.pi * m / nseg),
                            be_f * math.sin(s_dir * 2.0 * math.pi * m / nseg), ca, sa)
                    for m in range(nseg + 1)])
            segs.append(_seg(px, py, pz, pts[0][0], pts[0][1], pz, "feed", line))
            px, py = _emit_pts_path(segs, pts, pz, line)
            if typ == 0:
                segs.append(_seg(px, py, pz, cx, cy, pz, "feed", line))
                px, py = cx, cy
            _own_feed(segs, last, args, 14)
        segs.append(_seg(px, py, pz, px, py, top, "rapid", line))
        return segs, px, py, top

    if name == "dp_polygon" and len(args) >= 8:
        cx, cy, fdia, sides, cr, z, r1 = args[:7]
        sides = max(3, int(round(sides)))
        r2 = args[7] if len(args) > 7 else r1
        rot = args[8] if len(args) > 8 else 0.0
        typ = int(round(args[9])) if len(args) > 9 else 0
        dz = args[10] if len(args) > 10 else 0.0
        fin = args[12] if len(args) > 12 else 0.0
        cw = bool(int(round(args[16]))) if len(args) > 16 else False
        top = max(r1, r2)
        ri = fdia * 0.5
        ri_f = (ri + tr) if typ == 2 else max(0.0, ri - tr)
        ri_r = (ri_f + fin) if typ == 2 else max(0.0, ri_f - fin)
        cr_f = (cr + tr) if typ == 2 else max(0.0, cr - tr)
        cr_r = (cr_f + fin) if typ == 2 else max(0.0, cr_f - fin)
        ha = 180.0 / sides
        cos_h = math.cos(math.radians(ha))
        # (the corners go out further from round to round than the flats: in a triangle twice as far, so its rounds lie closer)
        step = min(WIDEST_STEP * eff_td * cos_h, args[11] if len(args) > 11 and args[11] > 0 else 0.6 * eff_td)
        s_dir = -1.0 if cw else 1.0
        a0 = rot + ha
        nl = max(1, math.ceil((r1 - z) / dz - 1e-4)) if dz > 0 else 1

        def _poly_ring(px0, py0, rj, rcj, zp, move_to_start):
            dc = (rj - rcj) / cos_h
            ang0 = math.radians(a0)
            sx = cx + dc * math.cos(ang0) + rcj * math.cos(ang0 + s_dir * math.radians(ha))
            sy = cy + dc * math.sin(ang0) + rcj * math.sin(ang0 + s_dir * math.radians(ha))
            if move_to_start and (abs(sx - px0) > 1e-6 or abs(sy - py0) > 1e-6):
                segs.append(_seg(px0, py0, zp, sx, sy, zp, "feed", line))
            px0, py0 = sx, sy
            for m in range(1, sides + 1):
                av = math.radians(a0 + s_dir * 360.0 * m / sides)
                vx, vy = cx + dc * math.cos(av), cy + dc * math.sin(av)
                if rcj > 5e-4:
                    nin = av - s_dir * math.radians(ha)
                    nout = av + s_dir * math.radians(ha)
                    tx1, ty1 = vx + rcj * math.cos(nin), vy + rcj * math.sin(nin)
                    tx2, ty2 = vx + rcj * math.cos(nout), vy + rcj * math.sin(nout)
                    segs.append(_seg(px0, py0, zp, tx1, ty1, zp, "feed", line))
                    segs.extend(_arc_segments(tx1, ty1, zp, tx2, ty2, zp, vx - tx1, vy - ty1, 0.0, 17, cw, line))
                    px0, py0 = tx2, ty2
                else:
                    segs.append(_seg(px0, py0, zp, vx, vy, zp, "feed", line))
                    px0, py0 = vx, vy
            return px0, py0

        dc0 = (ri_r - cr_r) / cos_h
        stx = cx if typ == 0 else (cx + dc0 * math.cos(math.radians(a0)) + cr_r * math.cos(math.radians(a0 + s_dir * ha)))
        sty = cy if typ == 0 else (cy + dc0 * math.sin(math.radians(a0)) + cr_r * math.sin(math.radians(a0 + s_dir * ha)))
        pz = z0
        if pz < top - 1e-6:
            segs.append(_seg(x0, y0, pz, x0, y0, top, "rapid", line))
            pz = top
        segs.append(_seg(x0, y0, pz, stx, sty, pz, "rapid", line))
        if top > r1 + 1e-6:
            segs.append(_seg(stx, sty, pz, stx, sty, r1, "rapid", line))
            pz = r1
        px, py = stx, sty
        for k in range(1, nl + 1):
            zp = r1 - (r1 - z) * k / nl
            if typ == 0 and k > 1:
                segs.append(_seg(px, py, pz, px, py, r1, "rapid", line))
                segs.append(_seg(px, py, r1, cx, cy, r1, "rapid", line))
                px, py, pz = cx, cy, r1
            segs.append(_seg(px, py, pz, px, py, zp, "feed", line))
            pz = zp
            nr = max(1, math.ceil(ri_r / max(1e-4, step) - 1e-4)) if (typ == 0 and ri_r > 1e-4) else (1 if typ != 0 else 0)
            for j in range(1, nr + 1):
                rj = (ri_r * j / nr) if typ == 0 else ri_r
                rcj = max(0.0, min(rj * 0.99, cr_r - (ri_r - rj))) if typ == 0 else cr_r
                px, py = _poly_ring(px, py, rj, rcj, pz, typ == 0)
            if typ == 0:
                segs.append(_seg(px, py, pz, cx, cy, pz, "feed", line))
                px, py = cx, cy
        last = len(segs)
        if fin > 1e-4:
            px, py = _poly_ring(px, py, ri_f, cr_f, pz, True)
            if typ == 0:
                segs.append(_seg(px, py, pz, cx, cy, pz, "feed", line))
                px, py = cx, cy
            _own_feed(segs, last, args, 15)
        segs.append(_seg(px, py, pz, px, py, top, "rapid", line))
        return segs, px, py, top

    if name == "dp_keyway" and len(args) >= 6:
        sx, sy, slen, wid, z, r1 = args[:6]
        r2 = args[6] if len(args) > 6 else r1
        rot = args[7] if len(args) > 7 else 0.0
        dz = args[8] if len(args) > 8 else 0.0
        fin = args[9] if len(args) > 9 else 0.0
        cw = bool(int(round(args[13]))) if len(args) > 13 else False
        top = max(r1, r2)
        ca, sa = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        lead = tr + 0.05 * room
        woff = max(0.0, (wid - eff_td) * 0.5)
        w_rgh = max(0.0, woff - fin)
        s_dir = 1.0 if cw else -1.0
        nl = max(1, math.ceil((r1 - z) / dz - 1e-4)) if dz > 0 else 1
        ex0, ey0 = _rot_pt(sx, sy, -lead, 0.0, ca, sa)
        ex1, ey1 = _rot_pt(sx, sy, max(0.0, slen - tr), 0.0, ca, sa)
        pz = z0
        if pz < top - 1e-6:
            segs.append(_seg(x0, y0, pz, x0, y0, top, "rapid", line))
            pz = top
        segs.append(_seg(x0, y0, pz, ex0, ey0, pz, "rapid", line))
        if top > r1 + 1e-6:
            segs.append(_seg(ex0, ey0, pz, ex0, ey0, r1, "rapid", line))
            pz = r1
        px, py = ex0, ey0
        for k in range(1, nl + 1):
            zp = r1 - (r1 - z) * k / nl
            if k > 1:
                segs.append(_seg(px, py, pz, px, py, r1, "rapid", line))
                segs.append(_seg(px, py, r1, ex0, ey0, r1, "rapid", line))
                pz, px, py = r1, ex0, ey0
            segs.append(_seg(px, py, pz, ex0, ey0, zp, "feed", line))
            pz = zp
            segs.append(_seg(ex0, ey0, pz, ex1, ey1, pz, "feed", line))
            if w_rgh > 1e-4:
                p1x, p1y = _rot_pt(sx, sy, max(0.0, slen - tr), s_dir * w_rgh, ca, sa)
                p2x, p2y = _rot_pt(sx, sy, -lead, s_dir * w_rgh, ca, sa)
                p3x, p3y = _rot_pt(sx, sy, -lead, -s_dir * w_rgh, ca, sa)
                p4x, p4y = _rot_pt(sx, sy, max(0.0, slen - tr), -s_dir * w_rgh, ca, sa)
                px, py = _emit_pts_path(segs, [(ex1, ey1), (p1x, p1y), (p2x, p2y), (p3x, p3y), (p4x, p4y), (ex1, ey1)], pz, line)
            segs.append(_seg(ex1, ey1, pz, ex0, ey0, pz, "feed", line))
            px, py = ex0, ey0
        if fin > 1e-4 and woff > 1e-4:
            last = len(segs)
            p1x, p1y = _rot_pt(sx, sy, max(0.0, slen - tr), -s_dir * woff, ca, sa)
            p2x, p2y = _rot_pt(sx, sy, -lead, -s_dir * woff, ca, sa)
            p3x, p3y = _rot_pt(sx, sy, -lead, s_dir * woff, ca, sa)
            p4x, p4y = _rot_pt(sx, sy, max(0.0, slen - tr), s_dir * woff, ca, sa)
            px, py = _emit_pts_path(segs, [(ex0, ey0), (p2x, p2y), (p1x, p1y), (p4x, p4y), (p3x, p3y), (ex0, ey0)], pz, line)
            _own_feed(segs, last, args, 12)
        segs.append(_seg(px, py, pz, px, py, top, "rapid", line))
        return segs, px, py, top

    if name == "dp_face_mill" and len(args) >= 6:
        cx, cy, w, h, z, r1 = args[:6]
        r2 = args[6] if len(args) > 6 else r1
        rot = args[7] if len(args) > 7 else 0.0
        dz = args[8] if len(args) > 8 else 0.0
        step = min(WIDEST_STEP * eff_td, args[9] if len(args) > 9 and args[9] > 0 else 0.65 * eff_td)
        over = args[10] if len(args) > 10 else 0.0
        fin = args[11] if len(args) > 11 else 0.0
        top = max(r1, r2)
        ca, sa = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        hx, hy = w * 0.5 + tr + over, max(0.0, h * 0.5 - tr * 0.5)
        npass = (1 + math.ceil((2.0 * hy) / max(1e-4, step) - 1e-4)) if hy > 1e-4 else 1
        z_rgh = z + fin if fin > 1e-4 and (r1 - z) > fin else z
        nl = max(1, math.ceil((r1 - z_rgh) / dz - 1e-4)) if dz > 0 else 1
        zs = [r1 - (r1 - z_rgh) * k / nl for k in range(1, nl + 1)]
        if z_rgh > z + 1e-4:
            zs.append(z)
        stx, sty = _rot_pt(cx, cy, -hx, -hy, ca, sa)
        pz = z0
        if pz < top - 1e-6:
            segs.append(_seg(x0, y0, pz, x0, y0, top, "rapid", line))
            pz = top
        px, py = x0, y0
        for idx_z, zp in enumerate(zs):
            if idx_z > 0:
                segs.append(_seg(px, py, pz, px, py, r1, "rapid", line))
                segs.append(_seg(px, py, r1, stx, sty, r1, "rapid", line))
            else:
                segs.append(_seg(px, py, pz, stx, sty, pz, "rapid", line))
                if top > r1 + 1e-6:          # (with no second plane above the first, LinuxCNC feeds down from where the tool is)
                    segs.append(_seg(stx, sty, pz, stx, sty, r1, "rapid", line))
                    pz = r1
            segs.append(_seg(stx, sty, pz if idx_z == 0 else r1, stx, sty, zp, "feed", line))
            down = len(segs)
            px, py, pz = stx, sty, zp
            for row in range(npass):
                yl = 0.0 if npass == 1 else (-hy + 2.0 * hy * row / (npass - 1))
                u_s, u_e = (-hx, hx) if row % 2 == 0 else (hx, -hx)
                ax0, ay0 = _rot_pt(cx, cy, u_s, yl, ca, sa)
                ax1, ay1 = _rot_pt(cx, cy, u_e, yl, ca, sa)
                px, py = _emit_pts_path(segs, [(px, py), (ax0, ay0), (ax1, ay1)], pz, line)
            if z_rgh > z + 1e-4 and idx_z == len(zs) - 1:
                _own_feed(segs, down, args, 14)
        segs.append(_seg(px, py, pz, px, py, top, "rapid", line))
        segs.append(_seg(px, py, top, cx, cy, top, "rapid", line))
        return segs, cx, cy, top

    if name == "dp_rect_boss" and len(args) >= 9:
        cx, cy, bw, bh, cr, sw, sh, z, r1 = args[:9]
        r2 = args[9] if len(args) > 9 else r1
        rot = args[10] if len(args) > 10 else 0.0
        dz = args[11] if len(args) > 11 else 0.0
        step = min(WIDEST_STEP * eff_td, args[12] if len(args) > 12 and args[12] > 0 else 0.6 * eff_td)
        fin = args[13] if len(args) > 13 else 0.0
        cw = bool(int(round(args[17]))) if len(args) > 17 else False
        top = max(r1, r2)
        ca, sa = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        ab, bb = bw * 0.5 + tr, bh * 0.5 + tr
        ao, bo = sw * 0.5 + tr, sh * 0.5 + tr
        span = max(ao - (ab + fin), bo - (bb + fin), 0.0)
        nr = max(1, math.ceil(span / max(1e-4, step) - 1e-4)) if span > 1e-4 else 1
        nl = max(1, math.ceil((r1 - z) / dz - 1e-4)) if dz > 0 else 1
        s_dir = -1.0 if cw else 1.0

        def _rbox(px0, py0, ax, by, rc_box, zp):
            c = min(ax, by, max(0.0, rc_box))
            corners = (
                (ax, -s_dir * (by - c)),
                (ax, s_dir * (by - c)),
                (ax - c, s_dir * by),
                (-(ax - c), s_dir * by),
                (-ax, s_dir * (by - c)),
                (-ax, -s_dir * (by - c)),
                (-(ax - c), -s_dir * by),
                (ax - c, -s_dir * by),
                (ax, -s_dir * (by - c)),
            )
            centers = (
                (ax - c, s_dir * (by - c)),
                (-(ax - c), s_dir * (by - c)),
                (-(ax - c), -s_dir * (by - c)),
                (ax - c, -s_dir * (by - c)),
            )
            p_last = _rot_pt(cx, cy, corners[0][0], corners[0][1], ca, sa)
            segs.append(_seg(px0, py0, zp, p_last[0], p_last[1], zp, "feed", line))
            for idx_c in range(4):
                e1 = _rot_pt(cx, cy, corners[2 * idx_c + 1][0], corners[2 * idx_c + 1][1], ca, sa)
                e2 = _rot_pt(cx, cy, corners[2 * idx_c + 2][0], corners[2 * idx_c + 2][1], ca, sa)
                segs.append(_seg(p_last[0], p_last[1], zp, e1[0], e1[1], zp, "feed", line))
                if c > 1e-4:
                    cc = _rot_pt(cx, cy, centers[idx_c][0], centers[idx_c][1], ca, sa)
                    segs.extend(_arc_segments(e1[0], e1[1], zp, e2[0], e2[1], zp, cc[0] - e1[0], cc[1] - e1[1], 0.0, 17, cw, line))
                else:
                    segs.append(_seg(e1[0], e1[1], zp, e2[0], e2[1], zp, "feed", line))
                p_last = e2
            return p_last

        stx, sty = _rot_pt(cx, cy, ao + 0.05 * room, 0.0, ca, sa)
        pz = z0
        if pz < top - 1e-6:
            segs.append(_seg(x0, y0, pz, x0, y0, top, "rapid", line))
            pz = top
        segs.append(_seg(x0, y0, pz, stx, sty, pz, "rapid", line))
        if top > r1 + 1e-6:
            segs.append(_seg(stx, sty, pz, stx, sty, r1, "rapid", line))
            pz = r1
        px, py = stx, sty
        for k in range(1, nl + 1):
            zp = r1 - (r1 - z) * k / nl
            if k > 1:
                segs.append(_seg(px, py, pz, px, py, r1, "rapid", line))
                segs.append(_seg(px, py, r1, stx, sty, r1, "rapid", line))
                px, py, pz = stx, sty, r1
            segs.append(_seg(px, py, pz, px, py, zp, "feed", line))
            pz = zp
            for j in range(nr + 1):
                t = j / nr
                ax = ao - (ao - (ab + fin)) * t
                by = bo - (bo - (bb + fin)) * t
                rc_j = tr + t * ((cr + tr + fin) - tr)
                px, py = _rbox(px, py, ax, by, rc_j, pz)
        if fin > 1e-4:
            last = len(segs)
            px, py = _rbox(px, py, ab, bb, cr + tr, pz)
            _own_feed(segs, last, args, 16)
        segs.append(_seg(px, py, pz, px, py, top, "rapid", line))
        return segs, px, py, top

    if name == "dp_circ_boss" and len(args) >= 6:
        cx, cy, bdia, sdia, z, r1 = args[:6]
        r2 = args[6] if len(args) > 6 else r1
        dz = args[7] if len(args) > 7 else 0.0
        step = min(WIDEST_STEP * eff_td, args[8] if len(args) > 8 and args[8] > 0 else 0.6 * eff_td)
        fin = args[9] if len(args) > 9 else 0.0
        cw = bool(int(round(args[13]))) if len(args) > 13 else False
        top = max(r1, r2)
        rb_fin, rb_rgh, r_out = bdia * 0.5 + tr, bdia * 0.5 + tr + fin, sdia * 0.5 + tr
        nr = max(1, math.ceil(max(0.0, r_out - rb_rgh) / max(1e-4, step) - 1e-4))
        nl = max(1, math.ceil((r1 - z) / dz - 1e-4)) if dz > 0 else 1
        stx = cx + r_out + 0.05 * room
        pz = z0
        if pz < top - 1e-6:
            segs.append(_seg(x0, y0, pz, x0, y0, top, "rapid", line))
            pz = top
        segs.append(_seg(x0, y0, pz, stx, cy, pz, "rapid", line))
        if top > r1 + 1e-6:
            segs.append(_seg(stx, cy, pz, stx, cy, r1, "rapid", line))
            pz = r1
        px, py = stx, cy
        for k in range(1, nl + 1):
            zp = r1 - (r1 - z) * k / nl
            if k > 1:
                segs.append(_seg(px, py, pz, px, py, r1, "rapid", line))
                segs.append(_seg(px, py, r1, stx, cy, r1, "rapid", line))
                px, py, pz = stx, cy, r1
            segs.append(_seg(px, py, pz, stx, cy, zp, "feed", line))
            pz, px, py = zp, stx, cy
            for j in range(nr + 1):
                rj = r_out - (r_out - rb_rgh) * j / nr
                px, py = _emit_full_circle(segs, px, py, cx, cy, rj, pz, cw, line)
            segs.append(_seg(px, py, pz, stx, cy, pz, "feed", line))
            px, py = stx, cy
        if fin > 1e-4:
            last = len(segs)
            px, py = _emit_full_circle(segs, px, py, cx, cy, rb_fin, pz, cw, line)
            segs.append(_seg(px, py, pz, stx, cy, pz, "feed", line))
            _own_feed(segs, last, args, 12)
            px, py = stx, cy
        segs.append(_seg(px, py, pz, px, py, top, "rapid", line))
        return segs, px, py, top

    if name == "dp_helix_bore" and len(args) >= 5:
        cx, cy, dia, z, r1 = args[:5]
        r2 = args[5] if len(args) > 5 else r1
        pitch = args[6] if len(args) > 6 and args[6] > 0 else 0.08 * u
        fin = args[7] if len(args) > 7 else 0.0
        cw = bool(int(round(args[11]))) if len(args) > 11 else False
        top = max(r1, r2)
        r_fin = max(0.001, dia * 0.5 - tr)
        if r_fin - fin <= 0.001:          # (no room for the stock: the helix makes the wall)
            fin = 0.0
        r_rgh = r_fin - fin
        r_core = min(r_rgh, 0.85 * tr)
        nt = max(1, math.ceil((r1 - z) / max(1e-4, pitch) - 1e-4))
        pz = z0
        if pz < top - 1e-6:
            segs.append(_seg(x0, y0, pz, x0, y0, top, "rapid", line))
            pz = top
        segs.append(_seg(x0, y0, pz, cx + r_core, cy, pz, "rapid", line))
        if top > r1 + 1e-6:
            segs.append(_seg(cx + r_core, cy, pz, cx + r_core, cy, r1, "rapid", line))
            pz = r1
        px, py = cx + r_core, cy
        wide = r_rgh > r_core + 5e-4      # (wider than the helix: opened out in layers of at most half the cutter's diameter)
        lay = max(1, int(0.5 * eff_td * nt / (r1 - z) + 1e-4)) if wide and r1 > z else nt
        nr = max(1, math.ceil((r_rgh - r_core) / max(1e-4, 0.65 * eff_td) - 1e-4)) if wide else 0
        for it in range(1, nt + 1):
            zt = r1 - (r1 - z) * it / nt
            down = len(segs)
            segs.extend(_arc_segments(px, py, pz, px, py, zt, -r_core, 0.0, 0.0, 17, cw, line))
            _own_feed(segs, down, args, 9)
            pz = zt
            if it % lay and it < nt:
                continue
            px, py = _emit_full_circle(segs, px, py, cx, cy, r_core, pz, cw, line)
            for j in range(1, nr + 1):
                px, py = _emit_full_circle(segs, px, py, cx, cy, r_core + (r_rgh - r_core) * j / nr, pz, cw, line)
            if it < nt:
                segs.append(_seg(px, py, pz, cx + r_core, cy, pz, "feed", line))
                px, py = cx + r_core, cy
        last = len(segs)
        if fin > 1e-4:
            px, py = _emit_full_circle(segs, px, py, cx, cy, r_fin, pz, cw, line)
        _own_feed(segs, last, args, 10)
        segs.append(_seg(px, py, pz, cx, cy, pz, "feed", line))
        segs.append(_seg(cx, cy, pz, cx, cy, top, "rapid", line))
        return segs, cx, cy, top

    if name == "dp_thread_mill" and len(args) >= 6:
        cx, cy, mdia, pitch, z, r1 = args[:6]
        r2 = args[6] if len(args) > 6 else r1
        mode = int(round(args[7])) if len(args) > 7 else 0
        hand = int(round(args[8])) if len(args) > 8 else 0
        passes = max(1, int(round(args[9]))) if len(args) > 9 else 1
        top = max(r1, r2)
        th_h = 0.6134 * pitch
        nt = max(1, math.ceil((r1 - z) / max(1e-4, pitch) - 1e-4))
        rsafe = (mdia * 0.5 + tr + 0.1 * room) if mode == 1 else 0.0
        cw_hand = bool(hand == 1)
        pz = z0
        if pz < top - 1e-6:
            segs.append(_seg(x0, y0, pz, x0, y0, top, "rapid", line))
            pz = top
        px, py = cx + rsafe, cy
        segs.append(_seg(x0, y0, pz, px, py, pz, "rapid", line))
        if top > r1 + 1e-6:
            segs.append(_seg(px, py, pz, px, py, r1, "rapid", line))
            pz = r1
        for p_i in range(1, passes + 1):
            rc = ((mdia * 0.5 - th_h * (1.0 - p_i / passes)) - tr) if mode == 0 else ((mdia * 0.5 - th_h * p_i / passes) + tr)
            rc = max(0.005 * u, rc)
            if p_i > 1:
                segs.append(_seg(px, py, pz, px, py, r1, "rapid", line))
                segs.append(_seg(px, py, r1, cx + rsafe, cy, r1, "rapid", line))
                px, py, pz = cx + rsafe, cy, r1
            segs.append(_seg(px, py, pz, cx + rsafe, cy, z, "feed", line))
            pz = z
            if mode == 0:
                segs.extend(_arc_segments(cx, cy, pz, cx + rc, cy, pz, 0.5 * rc, 0.0, 0.0, 17, cw_hand, line))
            else:
                segs.append(_seg(cx + rsafe, cy, pz, cx + rc, cy, pz, "feed", line))
            px, py = cx + rc, cy
            for t in range(1, nt + 1):
                zt = z + t * pitch
                segs.extend(_arc_segments(px, py, pz, px, py, zt, -rc, 0.0, 0.0, 17, cw_hand, line))
                pz = zt
            if mode == 0:
                segs.extend(_arc_segments(px, py, pz, cx, cy, pz, -0.5 * rc, 0.0, 0.0, 17, cw_hand, line))
                px, py = cx, cy
            else:
                segs.append(_seg(px, py, pz, cx + rsafe, cy, pz, "feed", line))
                px, py = cx + rsafe, cy
        segs.append(_seg(px, py, pz, px, py, top, "rapid", line))
        return segs, px, py, top

    if name == "dp_npt_thread_mill" and len(args) >= 7:
        cx, cy, mdia, pitch, ztop, z, r1 = args[:7]
        r2 = args[7] if len(args) > 7 else r1
        taper = args[8] if len(args) > 8 else 1.7899
        mode = int(round(args[9])) if len(args) > 9 else 0
        hand = int(round(args[10])) if len(args) > 10 else 0
        passes = max(1, int(round(args[11]))) if len(args) > 11 else 2
        spring = max(0, int(round(args[12]))) if len(args) > 12 else 1
        top = max(r1, r2)
        tan_t = math.tan(math.radians(max(0.0, min(44.0, taper))))
        th_h = 0.800 * max(1e-4, pitch)
        depth = max(1e-4, ztop - z)
        z_exit = min(top, ztop + 0.5 * pitch)
        z_retract = max(r1, z_exit)
        nseg = 60
        nsteps = max(nseg, math.ceil((z_exit - z) / max(1e-4, pitch) * nseg - 1e-4))
        rsafe = (mdia * 0.5 + tan_t * depth + tr + 0.1 * room) if mode == 1 else 0.0
        s_dir = -1.0 if hand == 1 else 1.0
        cw_hand = bool(hand == 1)
        min_rc = 0.005 * u
        pz = z0
        if pz < top - 1e-6:
            segs.append(_seg(x0, y0, pz, x0, y0, top, "rapid", line))
            pz = top
        px, py = cx + rsafe, cy
        segs.append(_seg(x0, y0, pz, px, py, pz, "rapid", line))
        if top > r1 + 1e-6:
            segs.append(_seg(px, py, pz, px, py, r1, "rapid", line))
            pz = r1
        for p_i in range(1, passes + spring + 1):
            frac = math.sqrt(p_i / passes) if p_i <= passes else 1.0
            if p_i > 1:
                segs.append(_seg(px, py, pz, px, py, z_retract, "rapid", line))
                segs.append(_seg(px, py, z_retract, cx + rsafe, cy, z_retract, "rapid", line))
                px, py, pz = cx + rsafe, cy, z_retract
            segs.append(_seg(px, py, pz, cx + rsafe, cy, z, "feed", line))
            pz = z
            if mode == 0:
                rc_bot = max(min_rc, mdia * 0.5 - tan_t * (ztop - z) - th_h * (1.0 - frac) - tr)
                segs.extend(_arc_segments(cx, cy, pz, cx + rc_bot, cy, pz, 0.5 * rc_bot, 0.0, 0.0, 17, cw_hand, line))
            else:
                rc_bot = mdia * 0.5 + tan_t * (ztop - z) - th_h * frac + tr
                segs.append(_seg(cx + rsafe, cy, pz, cx + rc_bot, cy, pz, "feed", line))
            px, py = cx + rc_bot, cy
            rc = rc_bot
            ux, uy = 1.0, 0.0
            for i in range(1, nsteps + 1):
                ang = s_dir * 2.0 * math.pi * i / nseg
                zp = z + pitch * i / nseg
                if mode == 0:
                    rc = max(min_rc, mdia * 0.5 - tan_t * (ztop - zp) - th_h * (1.0 - frac) - tr)
                else:
                    rc = mdia * 0.5 + tan_t * (ztop - zp) - th_h * frac + tr
                ux, uy = math.cos(ang), math.sin(ang)
                nx, ny = cx + rc * ux, cy + rc * uy
                segs.append(_seg(px, py, pz, nx, ny, zp, "feed", line))
                px, py, pz = nx, ny, zp
            if mode == 0:
                segs.extend(
                    _arc_segments(px, py, pz, cx, cy, pz, -0.5 * rc * ux, -0.5 * rc * uy, 0.0, 17, cw_hand, line)
                )
                px, py = cx, cy
            else:
                nx, ny = cx + rsafe * ux, cy + rsafe * uy
                segs.append(_seg(px, py, pz, nx, ny, pz, "feed", line))
                px, py = nx, ny
        segs.append(_seg(px, py, pz, px, py, top, "rapid", line))
        return segs, px, py, top

    if name == "dp_hole_line" and len(args) >= 9:
        sx, sy, dx, ang, n, skip, z, r1, r2 = args[:9]
        cyc = int(round(args[9])) if len(args) > 9 else 1
        ux, uy = math.cos(math.radians(ang)), math.sin(math.radians(ang))
        px, py, pz = x0, y0, z0
        for i in range(max(1, int(round(n)))):
            if i + 1 != int(round(skip)):
                hx, hy = sx + i * dx * ux, sy + i * dx * uy
                px, py, pz = _emit_hole_plunge(segs, px, py, pz, hx, hy, z, r1, r2, line, cyc=cyc, **_pecks(args, 9, u))
        return segs, px, py, pz

    if name == "dp_hole_grid" and len(args) >= 11:
        sx, sy, dx, dy, nx, ny, rot, zig, z, r1, r2 = args[:11]
        cyc = int(round(args[11])) if len(args) > 11 else 1
        cr, sr = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        px, py, pz = x0, y0, z0
        for iy in range(max(1, int(round(ny)))):
            rev = (int(round(zig)) == 1 and iy % 2 == 1)
            cols = range(max(1, int(round(nx))) - 1, -1, -1) if rev else range(max(1, int(round(nx))))
            ly = iy * dy
            for col in cols:
                lx = col * dx
                hx, hy = sx + lx * cr - ly * sr, sy + lx * sr + ly * cr
                px, py, pz = _emit_hole_plunge(segs, px, py, pz, hx, hy, z, r1, r2, line, cyc=cyc, **_pecks(args, 11, u))
        return segs, px, py, pz

    if name == "dp_chamfer" and len(args) >= 9:
        cx, cy, dia, cw, ang, tipd, ztop, r1, r2 = args[:9]
        mode = int(round(args[9])) if len(args) > 9 else 0
        cw_dir = bool(int(round(args[12]))) if len(args) > 12 else False
        top = max(r1, r2)
        rpart, tip_r = dia * 0.5, tipd * 0.5
        tan_h = math.tan(math.radians(max(5.0, ang * 0.5)))
        pz = z0
        if pz < top - 1e-6:
            segs.append(_seg(x0, y0, pz, x0, y0, top, "rapid", line))
            pz = top
        if mode == 0 and rpart + cw <= tr - 0.002 * u:
            ztip = ztop - (rpart + cw - tip_r) / tan_h
            segs.append(_seg(x0, y0, pz, cx, cy, pz, "rapid", line))
            if top > r1 + 1e-6:
                segs.append(_seg(cx, cy, pz, cx, cy, r1, "rapid", line))
                pz = r1
            segs.append(_seg(cx, cy, pz, cx, cy, ztip, "feed", line))
            segs.append(_seg(cx, cy, ztip, cx, cy, top, "rapid", line))
            return segs, cx, cy, top
        umid = max(tip_r + 0.5 * cw + 0.002 * u, min(tr - 0.5 * cw - 0.002 * u, 0.25 * (tipd + eff_td)))
        ztip = (ztop - 0.5 * cw / tan_h) - (umid - tip_r) / tan_h
        rorb = (rpart + 0.5 * cw - umid) if mode == 0 else (rpart - 0.5 * cw + umid)
        sx, sy = (cx, cy) if mode == 0 else (cx + rorb + cw + 0.04 * room, cy)
        segs.append(_seg(x0, y0, pz, sx, sy, pz, "rapid", line))
        if top > r1 + 1e-6:
            segs.append(_seg(sx, sy, pz, sx, sy, r1, "rapid", line))
            pz = r1
        segs.append(_seg(sx, sy, pz, sx, sy, ztip, "feed", line))
        px, py = _emit_full_circle(segs, sx, sy, cx, cy, rorb, ztip, cw_dir, line)
        segs.append(_seg(px, py, ztip, sx, sy, ztip, "feed", line))
        segs.append(_seg(sx, sy, ztip, sx, sy, top, "rapid", line))
        return segs, sx, sy, top

    if name == "dp_tslot" and len(args) >= 10:
        x1, y1, x2, y2, wid, zbot, ztop, thk, r1, r2 = args[:10]
        entry = args[10] if len(args) > 10 else 0.4 * u
        step = min(WIDEST_STEP * eff_td, args[11] if len(args) > 11 and args[11] > 0 else 0.25 * eff_td)
        top = max(r1, r2)
        slen = math.hypot(x2 - x1, y2 - y1)
        if slen <= 1e-4 or thk <= 1e-6:
            return segs, x0, y0, z0
        ux, uy = (x2 - x1) / slen, (y2 - y1) / slen
        nx, ny = -uy, ux
        ex, ey = x1 - entry * ux, y1 - entry * uy
        woff = max(0.0, 0.5 * (wid - eff_td))
        hcut = ztop - zbot
        nl = max(1, math.ceil(hcut / thk - 1e-4))
        pz = z0
        if pz < top - 1e-6:
            segs.append(_seg(x0, y0, pz, x0, y0, top, "rapid", line))
            pz = top
        segs.append(_seg(x0, y0, pz, ex, ey, pz, "rapid", line))
        if top > r1 + 1e-6:
            segs.append(_seg(ex, ey, pz, ex, ey, r1, "rapid", line))
            pz = r1
        for k in range(1, nl + 1):
            zp = zbot if k == nl else (ztop - thk - (hcut - thk) * (k - 1) / (nl - 1))
            segs.append(_seg(ex, ey, pz, ex, ey, zp, "feed", line))
            pz = zp
            segs.append(_seg(ex, ey, pz, x2, y2, pz, "feed", line))
            segs.append(_seg(x2, y2, pz, ex, ey, pz, "feed", line))
            if woff > 5e-4:
                ns = max(1, math.ceil(woff / max(1e-4, step) - 1e-4))
                for j in range(1, ns + 1):
                    d = woff * j / ns
                    last = len(segs)
                    _emit_pts_path(segs, [
                        (ex, ey), (ex + d * nx, ey + d * ny), (x2 + d * nx, y2 + d * ny),
                        (x2 - d * nx, y2 - d * ny), (ex - d * nx, ey - d * ny), (ex, ey),
                    ], pz, line)
                    if j == ns:
                        _own_feed(segs, last, args, 14)
        segs.append(_seg(ex, ey, pz, ex, ey, top, "rapid", line))
        return segs, ex, ey, top

    return None


def _preview_dp_subroutine(
    sub_name: str,
    args: list[float],
    x0: float,
    y0: float,
    z0: float,
    line: int,
    *,
    default_step: float = 0.20,
    tool_dia: float = 0.0,
) -> tuple[list[Segment], float, float, float]:
    """Generate accurate preview segments matching linuxcnc/subroutines/dp_*.ngc parameter order."""
    segs: list[Segment] = []
    name = sub_name.lower()

    if name == "dp_hole" and len(args) >= 3:
        # linuxcnc/subroutines/dp_hole.ngc: #1 x, #2 y, #3 z, #4 r1, #5 r2, #6 cyc
        hx, hy, hz = args[0], args[1], args[2]
        r1 = args[3] if len(args) > 3 else z0
        r2 = args[4] if len(args) > 4 else r1
        cyc = int(round(args[5])) if len(args) > 5 else 1
        px, py, pz = _emit_hole_plunge(segs, x0, y0, z0, hx, hy, hz, r1, r2, line, cyc=cyc, **_pecks(args, 5, default_step / 0.20))
        return segs, px, py, pz

    if name in ("dp_frame", "dp_cavity_rect") and len(args) >= 6:
        # linuxcnc/subroutines/dp_frame.ngc: #1 cx, #2 cy, #3 w, #4 h, #5 cr, #6 z, #7 r1, #8 r2, #9 type, ..., #13 peck, ..., #16 step, #17 rot
        # linuxcnc/subroutines/dp_cavity_rect.ngc: pocket only (#12 peck, #15 step, #16 rot)
        cx, cy = args[0], args[1]
        w, h = abs(args[2]), abs(args[3])
        hw, hh = w * 0.5, h * 0.5
        cr = min(abs(args[4]), hw, hh)
        fz = args[5]
        r1 = args[6] if len(args) > 6 else 0.1
        r2 = args[7] if len(args) > 7 else r1
        ptype = int(round(args[8])) if (name == "dp_frame" and len(args) > 8) else 3
        dir_idx = 9 if name == "dp_frame" else 8
        pdir = int(round(args[dir_idx])) if len(args) > dir_idx else 0
        is_ccw = (pdir == 0) if ptype != 2 else (pdir == 1)
        is_pocket = ptype in (3, 4)
        peck_idx = 12 if name == "dp_frame" else 11
        peck = abs(args[peck_idx]) if len(args) > peck_idx else 0.0
        fin_idx = 13 if name == "dp_frame" else 12
        fin_raw = abs(args[fin_idx]) if len(args) > fin_idx else 0.0
        fin = fin_raw if (ptype != 0 and fin_raw > 1e-6) else 0.0
        step_idx = 15 if name == "dp_frame" else 14
        raw_step = abs(args[step_idx]) if (len(args) > step_idx and abs(args[step_idx]) > 1e-4) else default_step
        rot_idx = 16 if name == "dp_frame" else 15
        rot_deg = args[rot_idx] if len(args) > rot_idx else 0.0
        ang_r = math.radians(rot_deg)
        cos_a, sin_a = math.cos(ang_r), math.sin(ang_r)

        def rpt(ux: float, uy: float) -> tuple[float, float]:
            if abs(rot_deg) <= 1e-6:
                return ux, uy
            return _rotate_pt(ux, uy, cx, cy, cos_a, sin_a)

        def lpt(lu: float, lv: float) -> tuple[float, float]:
            return rpt(cx + lu, cy + lv)

        def add_line(px: float, py: float, lu: float, lv: float, zp: float) -> tuple[float, float]:
            tx, ty = lpt(lu, lv)
            if abs(tx - px) > 1e-6 or abs(ty - py) > 1e-6:
                segs.append(_seg(px, py, zp, tx, ty, zp, "feed", line))
            return tx, ty

        def add_arc(px: float, py: float, lu: float, lv: float, di: float, dj: float, cw: bool, zp: float) -> tuple[float, float]:
            tx, ty = lpt(lu, lv)
            ci = di * cos_a - dj * sin_a
            cj = di * sin_a + dj * cos_a
            segs.extend(_arc_segments(px, py, zp, tx, ty, zp, ci, cj, 0.0, 17, cw, line))
            return tx, ty

        # Match linuxcnc/subroutines/dp_frame.ngc tool-radius offset when tool_dia > 0
        if tool_dia > 1e-6:
            tr = 0.5 * tool_dia
            if ptype == 0:
                eff_hw, eff_hh, eff_cr = hw, hh, cr
            elif ptype == 2:
                eff_hw, eff_hh, eff_cr = hw + tr, hh + tr, cr + tr
            else:
                eff_hw = max(0.0, hw - tr)
                eff_hh = max(0.0, hh - tr)
                eff_cr = (cr - tr) if cr > tr else 0.0
        else:
            eff_hw, eff_hh, eff_cr = hw, hh, cr

        # Roughing dimensions stay `fin` off the finished wall when a finish pass is active.
        if fin > 0.0:
            if ptype == 2:
                r_hw, r_hh, r_cr = eff_hw + fin, eff_hh + fin, eff_cr + fin
            else:
                r_hw = max(0.0, eff_hw - fin)
                r_hh = max(0.0, eff_hh - fin)
                r_cr = max(0.0, eff_cr - fin)
        else:
            r_hw, r_hh, r_cr = eff_hw, eff_hh, eff_cr

        min_half = min(r_hw, r_hh)
        nk = 0
        if is_pocket and min_half > 1e-4:
            if tool_dia > 1e-6:
                st_in = (0.6 * tool_dia) if (len(args) <= step_idx or abs(args[step_idx]) <= 1e-4) else abs(args[step_idx])
                eff_step = max(0.05 * tool_dia, min(WIDEST_STEP * tool_dia, st_in))
                nk = max(1, min(MOST_ROUNDS, int(math.ceil(min_half * math.sqrt(2.0) / eff_step - 1e-4))))
                if ptype == 4 and min_half <= 0.85 * tool_dia:
                    nk = 1
            else:
                eff_step = max(min_half / 16.0, raw_step)
                nk = max(1, min(32, int(math.ceil(min_half * math.sqrt(2.0) / eff_step - 1e-4))))

        def _ll_start(hw_v: float, hh_v: float, cr_v: float) -> tuple[float, float]:
            cr_e = min(max(0.0, cr_v), hw_v, hh_v)
            if is_ccw:
                return lpt(-hw_v + cr_e, -hh_v)
            return lpt(-hw_v, -hh_v + cr_e)

        if is_pocket:
            start_x, start_y = cx, cy
        else:
            start_x, start_y = _ll_start(r_hw, r_hh, r_cr)
        z_clr = max(r1, r2)
        z_cur = z0
        if z_cur < z_clr - 1e-6:
            segs.append(_seg(x0, y0, z_cur, x0, y0, z_clr, "rapid", line))
            z_cur = z_clr
        z_app = max(z_cur, z_clr)
        segs.append(_seg(x0, y0, z_cur, start_x, start_y, z_app, "rapid", line))
        if abs(r1 - z_app) > 1e-6:
            segs.append(_seg(start_x, start_y, z_app, start_x, start_y, r1, "rapid", line))

        n_passes = 1
        if peck > 1e-6 and r1 > fz + 1e-6:
            n_passes = max(1, min(MOST_ROUNDS // max(1, nk), math.ceil((r1 - fz) / peck - 1e-4)))
        prev_z = r1
        cur_x, cur_y = start_x, start_y
        for pass_idx in range(1, n_passes + 1):
            zp = fz if n_passes == 1 else (r1 - (r1 - fz) * (pass_idx / n_passes))
            if is_pocket:
                if pass_idx > 1:
                    if prev_z < r1 - 1e-6:
                        segs.append(_seg(cur_x, cur_y, prev_z, cur_x, cur_y, r1, "rapid", line))
                    if abs(cur_x - cx) > 1e-6 or abs(cur_y - cy) > 1e-6:
                        segs.append(_seg(cur_x, cur_y, r1, cx, cy, r1, "rapid", line))
                    segs.append(_seg(cx, cy, r1, cx, cy, zp, "feed", line))
                else:
                    segs.append(_seg(start_x, start_y, prev_z, start_x, start_y, zp, "feed", line))
                px, py = cx, cy
                exu, exv = r_hw - min_half, r_hh - min_half
                if nk == 0:
                    px, py = add_line(px, py, exu, exv, zp)
                    px, py = add_line(px, py, -exu, -exv, zp)
                else:
                    sp = min_half / nk
                    p1, q1 = exu + sp, exv + sp
                    c1 = max(0.0, r_cr - (min_half - sp))
                    if r_hw >= r_hh:
                        px, py = add_line(px, py, p1 - c1, 0.0, zp)
                        px, py = add_line(px, py, -p1 + c1, 0.0, zp)
                        if is_ccw:
                            px, py = add_line(px, py, -p1 + c1, -q1, zp)
                        else:
                            px, py = add_line(px, py, -p1, -q1 + c1, zp)
                    else:
                        px, py = add_line(px, py, 0.0, q1 - c1, zp)
                        px, py = add_line(px, py, 0.0, -q1 + c1, zp)
                        if is_ccw:
                            px, py = add_line(px, py, 0.0, -q1, zp)
                        else:
                            px, py = add_line(px, py, 0.0, -q1, zp)
                            px, py = add_line(px, py, -p1 + c1, -q1, zp)
                            if c1 > 1e-6:
                                px, py = add_arc(px, py, -p1, -q1 + c1, 0.0, c1, True, zp)

                    for r in range(1, nk + 1):
                        if r == nk:
                            p, q, c = r_hw, r_hh, r_cr
                        else:
                            dj = min_half - r * sp
                            p, q, c = r_hw - dj, r_hh - dj, max(0.0, r_cr - dj)
                        if is_ccw:
                            px, py = add_line(px, py, p - c, -q, zp)
                            if c > 1e-6:
                                px, py = add_arc(px, py, p, -q + c, 0.0, c, False, zp)
                            px, py = add_line(px, py, p, q - c, zp)
                            if c > 1e-6:
                                px, py = add_arc(px, py, p - c, q, -c, 0.0, False, zp)
                            px, py = add_line(px, py, -p + c, q, zp)
                            if c > 1e-6:
                                px, py = add_arc(px, py, -p, q - c, 0.0, -c, False, zp)
                            if r < nk:
                                if r + 1 == nk:
                                    qn, cn = r_hh, r_cr
                                else:
                                    djn = min_half - (r + 1) * sp
                                    qn, cn = r_hh - djn, max(0.0, r_cr - djn)
                                ct = min(cn, p)
                                px, py = add_line(px, py, -p, -qn + ct, zp)
                                if ct > 1e-6:
                                    px, py = add_arc(px, py, -p + ct, -qn, ct, 0.0, False, zp)
                            else:
                                px, py = add_line(px, py, -p, -q + c, zp)
                                if c > 1e-6:
                                    px, py = add_arc(px, py, -p + c, -q, c, 0.0, False, zp)
                                uov = min(p - c, -p + c + sp)
                                if uov > -p + c + 1e-6:
                                    px, py = add_line(px, py, uov, -q, zp)
                        else:
                            px, py = add_line(px, py, -p, q - c, zp)
                            if c > 1e-6:
                                px, py = add_arc(px, py, -p + c, q, c, 0.0, True, zp)
                            px, py = add_line(px, py, p - c, q, zp)
                            if c > 1e-6:
                                px, py = add_arc(px, py, p, q - c, 0.0, -c, True, zp)
                            px, py = add_line(px, py, p, -q + c, zp)
                            if c > 1e-6:
                                px, py = add_arc(px, py, p - c, -q, -c, 0.0, True, zp)
                            if r < nk:
                                if r + 1 == nk:
                                    pn, cn = r_hw, r_cr
                                else:
                                    djn = min_half - (r + 1) * sp
                                    pn, cn = r_hw - djn, max(0.0, r_cr - djn)
                                ct = min(cn, q)
                                px, py = add_line(px, py, -pn + ct, -q, zp)
                                if ct > 1e-6:
                                    px, py = add_arc(px, py, -pn, -q + ct, 0.0, ct, True, zp)
                            else:
                                px, py = add_line(px, py, -p + c, -q, zp)
                                if c > 1e-6:
                                    px, py = add_arc(px, py, -p, -q + c, 0.0, c, True, zp)
                                vov = min(q - c, -q + c + sp)
                                if vov > -q + c + 1e-6:
                                    px, py = add_line(px, py, -p, vov, zp)
                cur_x, cur_y = px, py
            else:
                if abs(cur_x - start_x) > 1e-6 or abs(cur_y - start_y) > 1e-6:
                    segs.append(_seg(cur_x, cur_y, prev_z, start_x, start_y, prev_z, "feed", line))
                segs.append(_seg(start_x, start_y, prev_z, start_x, start_y, zp, "feed", line))
                cur_x, cur_y = _emit_rect_loop(
                    segs, cx, cy, r_hw, r_hh, r_cr, zp, rpt, cos_a, sin_a, line,
                    start_corner="lower_left", ccw=is_ccw,
                )
            prev_z = zp
        if fin > 0.0:
            finish_start = len(segs)
            fin_sx, fin_sy = _ll_start(eff_hw, eff_hh, eff_cr)
            if abs(fin_sx - cur_x) > 1e-6 or abs(fin_sy - cur_y) > 1e-6:
                segs.append(_seg(cur_x, cur_y, prev_z, fin_sx, fin_sy, prev_z, "feed", line))
            cur_x, cur_y = _emit_rect_loop(
                segs, cx, cy, eff_hw, eff_hh, eff_cr, prev_z, rpt, cos_a, sin_a, line,
                start_corner="lower_left", ccw=is_ccw,
            )
            _own_feed(segs, finish_start, args, fin_idx + 1)
        segs.append(_seg(cur_x, cur_y, prev_z, cur_x, cur_y, z_clr, "rapid", line))
        if abs(x0 - cur_x) > 1e-6 or abs(y0 - cur_y) > 1e-6:
            segs.append(_seg(cur_x, cur_y, z_clr, x0, y0, z_clr, "rapid", line))
        return segs, x0, y0, z_clr

    if name == "dp_circle" and len(args) >= 5:
        # linuxcnc/subroutines/dp_circle.ngc: #1 cx, #2 cy, #3 dia, #4 z, #5 r1, #6 r2, #7 type, #8 dir, ..., #11 peck, #12 fin, ..., #14 step, #15 helix
        cx, cy, dia, cz, r1 = args[:5]
        r2 = args[5] if len(args) > 5 else r1
        ctype = int(round(args[6])) if len(args) > 6 else 1
        cdir = int(round(args[7])) if len(args) > 7 else 0
        is_ccw = (cdir == 0) if ctype != 2 else (cdir == 1)
        cw = not is_ccw
        peck = abs(args[10]) if len(args) > 10 else 0.0
        fin_raw = abs(args[11]) if len(args) > 11 else 0.0
        fin = fin_raw if (ctype != 0 and fin_raw > 1e-6) else 0.0
        raw_step = abs(args[13]) if (len(args) > 13 and abs(args[13]) > 1e-4) else default_step
        helix = bool(int(round(args[14]))) if len(args) > 14 else False
        rad = abs(dia) * 0.5
        if rad <= 0:
            return segs, x0, y0, z0
        if tool_dia > 1e-6:
            tr = 0.5 * tool_dia
            if ctype == 0:
                eff_rad = rad
            elif ctype == 2:
                eff_rad = rad + tr
            else:
                eff_rad = max(0.0, rad - tr)
        else:
            eff_rad = rad
        if fin > 0.0:
            # (the stock is left in a bore hardly wider than its cutter, too; where it leaves nothing at all to go round, LinuxCNC refuses the cycle)
            r_rough = (eff_rad + fin) if ctype == 2 else eff_rad - fin if eff_rad - fin > 1e-6 else min(0.02, eff_rad)
        else:
            r_rough = eff_rad
        radii: list[float]
        if ctype == 3:
            if tool_dia > 1e-6:
                st_in = (0.6 * tool_dia) if (len(args) <= 13 or abs(args[13]) <= 1e-4) else abs(args[13])
                eff_step = max(0.05 * tool_dia, min(WIDEST_STEP * tool_dia, st_in))
                n_rings = max(1, min(MOST_ROUNDS, int(math.ceil(r_rough / eff_step - 1e-4))))
            else:
                eff_step = max(r_rough / 16.0, raw_step)
                n_rings = max(1, min(16, int(math.ceil(r_rough / eff_step))))
            radii = [r_rough * (k / n_rings) for k in range(1, n_rings + 1)]
        else:
            radii = [r_rough]

        z_clr = max(r1, r2)
        z_cur = z0
        if z_cur < z_clr - 1e-6:
            segs.append(_seg(x0, y0, z_cur, x0, y0, z_clr, "rapid", line))
            z_cur = z_clr
        z_app = max(z_cur, z_clr)
        helix_r = min(0.5 * (0.5 * tool_dia if tool_dia > 1e-6 else raw_step), r_rough)
        hel = helix and ctype != 2
        if ctype == 3 and not hel:
            sx0, sy0 = cx, cy
            entry_r = r_rough
        else:
            entry_r = helix_r if (hel and ctype == 3) else radii[0]
            sx0, sy0 = cx, cy - entry_r
        segs.append(_seg(x0, y0, z_cur, sx0, sy0, z_app, "rapid", line))
        if abs(r1 - z_app) > 1e-6:
            segs.append(_seg(sx0, sy0, z_app, sx0, sy0, r1, "rapid", line))
        n_passes = 1
        if peck > 1e-6 and r1 > cz + 1e-6:
            n_passes = max(1, min(MOST_ROUNDS // len(radii), math.ceil((r1 - cz) / peck - 1e-4)))
        prev_z = r1
        cur_x, cur_y = sx0, sy0
        for pass_idx in range(1, n_passes + 1):
            zp = cz if n_passes == 1 else (r1 - (r1 - cz) * (pass_idx / n_passes))
            if pass_idx > 1 and hel:          # (the next helix goes on from the floor of this pass)
                if abs(cur_x - sx0) > 1e-6 or abs(cur_y - sy0) > 1e-6:
                    segs.append(_seg(cur_x, cur_y, prev_z, sx0, sy0, prev_z, "feed", line))
            elif pass_idx > 1:
                if prev_z < r1 - 1e-6:
                    segs.append(_seg(cur_x, cur_y, prev_z, cur_x, cur_y, r1, "rapid", line))
                if abs(cur_x - sx0) > 1e-6 or abs(cur_y - sy0) > 1e-6:
                    segs.append(_seg(cur_x, cur_y, r1, sx0, sy0, r1, "rapid", line))
                prev_z = r1
            if hel and entry_r > 1e-4 and abs(prev_z - zp) > 1e-6:
                down = len(segs)
                segs.extend(_arc_segments(sx0, sy0, prev_z, sx0, sy0, zp, 0.0, entry_r, 0.0, 17, cw, line))
                _own_feed(segs, down, args, 9)
                segs.extend(_arc_segments(sx0, sy0, zp, sx0, sy0, zp, 0.0, entry_r, 0.0, 17, cw, line))
            else:
                segs.append(_seg(sx0, sy0, prev_z, sx0, sy0, zp, "feed", line))
            if ctype == 3:
                py = sy0
                for rk in radii:
                    ty = cy - rk
                    if abs(ty - py) > 1e-6:
                        segs.append(_seg(cx, py, zp, cx, ty, zp, "feed", line))
                    segs.extend(_arc_segments(cx, ty, zp, cx, ty, zp, 0.0, rk, 0.0, 17, cw, line))
                    py = ty
                cur_x, cur_y = cx, py
            elif not hel:
                segs.extend(_arc_segments(cx, cy - r_rough, zp, cx, cy - r_rough, zp, 0.0, r_rough, 0.0, 17, cw, line))
                cur_x, cur_y = cx, cy - r_rough
            else:
                cur_x, cur_y = sx0, sy0
            prev_z = zp
        if fin > 0.0:
            finish_start = len(segs)
            fin_y = cy - eff_rad
            if abs(cx - cur_x) > 1e-6 or abs(fin_y - cur_y) > 1e-6:
                segs.append(_seg(cur_x, cur_y, prev_z, cx, fin_y, prev_z, "feed", line))
            segs.extend(_arc_segments(cx, fin_y, prev_z, cx, fin_y, prev_z, 0.0, eff_rad, 0.0, 17, cw, line))
            _own_feed(segs, finish_start, args, 12)
            cur_x, cur_y = cx, fin_y
        segs.append(_seg(cur_x, cur_y, prev_z, cur_x, cur_y, z_clr, "rapid", line))
        if abs(x0 - cur_x) > 1e-6 or abs(y0 - cur_y) > 1e-6:
            segs.append(_seg(cur_x, cur_y, z_clr, x0, y0, z_clr, "rapid", line))
        return segs, x0, y0, z_clr

    if name == "dp_bolt_circle" and len(args) >= 8:
        # linuxcnc/subroutines/dp_bolt_circle.ngc: #1 cx, #2 cy, #3 rad, #4 a0, #5 n, #6 span, #7 skip, #8 z, #9 r1, #10 r2, #11 cyc
        cx, cy, rad, a0, n_holes, span, skip, hz = args[:8]
        r1 = args[8] if len(args) > 8 else 0.1
        r2 = args[9] if len(args) > 9 else r1
        cyc = int(round(args[10])) if len(args) > 10 else 1
        count = max(1, int(round(n_holes)))
        skip_idx = int(round(skip))
        step_deg = (span / count) if (abs(abs(span) - 360.0) < 1e-6 or count == 1) else (span / (count - 1))
        px, py, pz = x0, y0, z0
        for idx in range(count):
            if skip_idx == idx + 1:
                continue
            ang = math.radians(a0 + idx * step_deg)
            hx = cx + rad * math.cos(ang)
            hy = cy + rad * math.sin(ang)
            px, py, pz = _emit_hole_plunge(segs, px, py, pz, hx, hy, hz, r1, r2, line, cyc=cyc, **_pecks(args, 10, default_step / 0.20))
        return segs, px, py, pz

    if name in ("dp_cavity_hemi", "dp_cavity_toroid") and len(args) >= 5:
        # linuxcnc/subroutines/dp_cavity_hemi.ngc: #1 cx, #2 cy, #3 ztop, #4 rad, #5 dz, #6 f, #7 r2, #8 dir
        # linuxcnc/subroutines/dp_cavity_toroid.ngc: #1 cx, #2 cy, #3 ztop, #4 rmaj, #5 rmin, #6 dz, #7 f, #8 r2
        # Move for move what the subroutines do: Z is the ball tip and the ball centre runs on a
        # sphere (or torus) one tool radius inside the cavity. Levels of at most dz; each level
        # feeds down on the start point, then concentric circles one tool radius apart out to
        # where the ball touches the wall (the toroid: its centre circle, then out to the outer
        # wall and in to the inner wall), and back. Bad arguments draw nothing, as the
        # subroutines abort before any motion.
        toroid = name == "dp_cavity_toroid"
        cx, cy, ztop = args[0], args[1], args[2]
        if toroid:
            rmaj, rad = args[3], args[4]
            dz = args[5] if len(args) > 5 else 0.05
            r2 = args[7] if len(args) > 7 else ztop + 0.5
            cw = False
        else:
            rmaj, rad = 0.0, args[3]
            dz = args[4]
            r2 = args[6] if len(args) > 6 else ztop + 0.5
            cw = len(args) > 7 and int(round(args[7])) == 1
        # The tool table gives the ball; with no diameter there (the subroutine would abort)
        # draw it with a 1/4 in ball, or half the cavity radius if that is smaller.
        tr = 0.5 * tool_dia if tool_dia > 1e-6 else min(0.625 * default_step, 0.5 * rad)
        if rad <= tr or dz <= 0 or r2 < ztop or (toroid and rmaj < rad):
            return segs, x0, y0, z0
        rc = rad - tr
        n_lev = max(1, math.ceil(rad / dz - 1e-4))
        sx = cx + rmaj
        z_cur = z0
        if z_cur < r2:
            segs.append(_seg(x0, y0, z_cur, x0, y0, r2, "rapid", line))
            z_cur = r2
        segs.append(_seg(x0, y0, z_cur, sx, cy, z_cur, "rapid", line))
        z_app = min(ztop + dz, r2)
        segs.append(_seg(sx, cy, z_cur, sx, cy, z_app, "rapid", line))
        z_cur = z_app

        def circle(r: float, z: float) -> None:
            segs.extend(_arc_segments(cx + r, cy, z, cx + r, cy, z, -r, 0.0, 0.0, 17, cw, line))

        for k in range(1, n_lev + 1):
            zt = ztop - rad * k / n_lev
            e = zt + tr - ztop
            reach = math.sqrt(rc * rc - e * e) if rc * rc > e * e else 0.0
            segs.append(_seg(sx, cy, z_cur, sx, cy, zt, "feed", line))
            z_cur = zt
            if toroid:
                circle(rmaj, zt)
            if reach > 1e-6:
                n_ring = max(1, math.ceil(reach / tr - 1e-4))
                px = sx
                for side in ((1, -1) if toroid else (1,)):
                    for j in range(1, n_ring + 1):
                        rj = rmaj + side * reach * j / n_ring
                        segs.append(_seg(px, cy, zt, cx + rj, cy, zt, "feed", line))
                        px = cx + rj
                        circle(rj, zt)
                segs.append(_seg(px, cy, zt, sx, cy, zt, "feed", line))
        segs.append(_seg(sx, cy, z_cur, sx, cy, r2, "rapid", line))
        return segs, sx, cy, r2

    if name == "dp_cavity_swept" and len(args) >= 7:
        # linuxcnc/subroutines/dp_cavity_swept.ngc: #1 sx, #2 sy, #3 zref, #4 r_start, #5 r_end,
        # #6 length, #7 inc, #8 a_start, #9 a_end, #10 s_start, #11 s_end,
        # #12 b_start, #13 b_end, #14 mode (8 concave, 9 convex), #15 f, #16 rot
        sx, sy, zref = args[0], args[1], args[2]
        r_start, r_end = abs(args[3]), abs(args[4])
        length = args[5]
        inc = abs(args[6])
        a_start = args[7] if len(args) > 7 else 0.0
        a_end = args[8] if len(args) > 8 else 180.0
        s_start = max(0.0, args[9]) if len(args) > 9 else 0.0
        s_end = max(0.0, args[10]) if len(args) > 10 else s_start
        b_start = max(0.0, args[11]) if len(args) > 11 else 0.0
        b_end = max(0.0, args[12]) if len(args) > 12 else b_start
        mode = int(round(args[13])) if len(args) > 13 else 8
        rot = args[15] if len(args) > 15 else 0.0
        if abs(length) <= 1e-6 or inc <= 1e-6 or a_end <= a_start:
            return segs, x0, y0, z0
        tr = max(0.0, 0.5 * tool_dia)
        clr = 0.5 * default_step  # 0.1 in / 2.54 mm
        ca = math.cos(math.radians(rot))
        sa = math.sin(math.radians(rot))
        n_slices = max(1, math.ceil(abs(length) / inc - 1e-4))
        z_cur = z0
        if z_cur < zref - 1e-6:
            segs.append(_seg(x0, y0, z_cur, x0, y0, zref, "rapid", line))
            z_cur = zref
        if abs(x0 - sx) > 1e-6 or abs(y0 - sy) > 1e-6:
            segs.append(_seg(x0, y0, z_cur, sx, sy, z_cur, "rapid", line))
        if abs(z_cur - zref) > 1e-6:
            segs.append(_seg(sx, sy, z_cur, sx, sy, zref, "rapid", line))
        cur_cx, cur_cy = sx, sy
        n_prof = 36
        for k in range(n_slices + 1):
            t = k / n_slices
            ly = t * length
            rk = r_start + t * (r_end - r_start)
            sk = s_start + t * (s_end - s_start)
            bk = b_start + t * (b_end - b_start)
            reff = max(0.0, (rk - tr) if mode == 8 else (rk + tr))
            cx_w = sx - ly * sa
            cy_w = sy + ly * ca
            if k > 0:
                segs.append(_seg(cur_cx, cur_cy, zref, cx_w, cy_w, zref, "rapid", line))
            cur_cx, cur_cy = cx_w, cy_w
            c0, s0 = math.cos(math.radians(a_start)), math.sin(math.radians(a_start))
            lx0 = (bk + reff * c0) if a_start <= 90.0 else (-bk + reff * c0)
            wx0 = sx + lx0 * ca - ly * sa
            wy0 = sy + lx0 * sa + ly * ca
            if mode == 8:
                z_base = zref - clr - sk
                lz0 = z_base - reff * s0
            else:
                z_tan = zref - clr - reff
                lz0 = z_tan + reff * s0
            segs.append(_seg(cx_w, cy_w, zref, wx0, wy0, zref, "feed", line))
            if mode == 9 and sk > 1e-6:
                segs.append(_seg(wx0, wy0, zref, wx0, wy0, z_tan - sk, "feed", line))
                segs.append(_seg(wx0, wy0, z_tan - sk, wx0, wy0, lz0, "feed", line))
            else:
                segs.append(_seg(wx0, wy0, zref, wx0, wy0, lz0, "feed", line))
            px, py, pz = wx0, wy0, lz0
            did_flat = False
            for m in range(1, n_prof + 1):
                ang = a_start + (m / n_prof) * (a_end - a_start)
                if not did_flat and bk > 1e-6 and a_start < 90.0 < ang:
                    did_flat = True
                    fb_z = (z_base - reff) if mode == 8 else (zref - clr)
                    for sign in (1.0, -1.0):
                        fx = sx + (sign * bk) * ca - ly * sa
                        fy = sy + (sign * bk) * sa + ly * ca
                        segs.append(_seg(px, py, pz, fx, fy, fb_z, "feed", line))
                        px, py, pz = fx, fy, fb_z
                cm = math.cos(math.radians(ang))
                sm = math.sin(math.radians(ang))
                lxm = (bk + reff * cm) if ang <= 90.0 else (-bk + reff * cm)
                lzm = (z_base - reff * sm) if mode == 8 else (z_tan + reff * sm)
                wxm = sx + lxm * ca - ly * sa
                wym = sy + lxm * sa + ly * ca
                segs.append(_seg(px, py, pz, wxm, wym, lzm, "feed", line))
                px, py, pz = wxm, wym, lzm
            if mode == 9 and sk > 1e-6:
                segs.append(_seg(px, py, pz, px, py, z_tan - sk, "feed", line))
                pz = z_tan - sk
            segs.append(_seg(px, py, pz, px, py, zref, "feed", line))
            segs.append(_seg(px, py, zref, cx_w, cy_w, zref, "rapid", line))
        return segs, cur_cx, cur_cy, zref

    if name == "dp_probe" and len(args) >= 5:
        # linuxcnc/subroutines/dp_probe.ngc: #1 mode (0..6), #2 x, #3 y, #4 z, #5 dist, #6 f, #7 dia, #8 r2
        mode = int(round(args[0]))
        px, py, pz = args[1], args[2], args[3]
        dist = args[4]
        dia = abs(args[6]) if len(args) > 6 else 0.0
        r2 = args[7] if len(args) > 7 else max(z0, pz + 0.5)
        z_clr = max(z0, r2)
        if abs(z_clr - z0) > 1e-6:
            segs.append(_seg(x0, y0, z0, x0, y0, z_clr, "rapid", line))
        segs.append(_seg(x0, y0, z_clr, px, py, z_clr, "rapid", line))
        if mode == 4:
            if abs(pz - z_clr) > 1e-6:
                segs.append(_seg(px, py, z_clr, px, py, pz, "feed", line))
            z_end = pz - abs(dist)
            segs.append(_seg(px, py, pz, px, py, z_end, "feed", line))
            segs.append(_seg(px, py, z_end, px, py, r2, "rapid", line))
        elif mode in (0, 1, 2, 3):
            if abs(pz - z_clr) > 1e-6:
                segs.append(_seg(px, py, z_clr, px, py, pz, "feed", line))
            dx, dy = ((dist, 0.0), (-dist, 0.0), (0.0, dist), (0.0, -dist))[mode]
            segs.append(_seg(px, py, pz, px + dx, py + dy, pz, "feed", line))
            segs.append(_seg(px, py, pz, px, py, r2, "rapid", line))
        elif mode == 5:
            if abs(pz - z_clr) > 1e-6:
                segs.append(_seg(px, py, z_clr, px, py, pz, "feed", line))
            rad = max(0.1, dia * 0.5)
            for dx, dy in ((rad, 0.0), (-rad, 0.0), (0.0, rad), (0.0, -rad)):
                segs.append(_seg(px, py, pz, px + dx, py + dy, pz, "feed", line))
            segs.append(_seg(px, py, pz, px, py, r2, "rapid", line))
        elif mode == 6:
            rn = max(0.05, dia * 0.5)
            out_r = rn + abs(dist)
            in_r = max(0.0, rn - abs(dist))
            cx_b, cy_b, cz_b = px, py, z_clr
            for sx_off, sy_off, tx_off, ty_off in (
                (out_r, 0.0, in_r, 0.0),
                (-out_r, 0.0, -in_r, 0.0),
                (0.0, out_r, 0.0, in_r),
                (0.0, -out_r, 0.0, -in_r),
            ):
                ox_b, oy_b = px + sx_off, py + sy_off
                ix_b, iy_b = px + tx_off, py + ty_off
                segs.append(_seg(cx_b, cy_b, cz_b, ox_b, oy_b, r2, "rapid", line))
                segs.append(_seg(ox_b, oy_b, r2, ox_b, oy_b, pz, "feed", line))
                segs.append(_seg(ox_b, oy_b, pz, ix_b, iy_b, pz, "feed", line))
                segs.append(_seg(ix_b, iy_b, pz, ox_b, oy_b, pz, "rapid", line))
                segs.append(_seg(ox_b, oy_b, pz, ox_b, oy_b, r2, "rapid", line))
                cx_b, cy_b, cz_b = ox_b, oy_b, r2
            segs.append(_seg(cx_b, cy_b, cz_b, px, py, r2, "rapid", line))
        else:
            segs.append(_seg(px, py, z_clr, px, py, r2, "rapid", line))
        return segs, px, py, r2

    ext_res = _preview_ext_subroutine(name, args, x0, y0, z0, line, default_step, tool_dia)
    if ext_res is not None:
        return ext_res

    return segs, x0, y0, z0


def parse_gcode_segments(
    gcode_text: str,
    *,
    tool_diameters: dict[int, float] | None = None,
) -> list[Segment]:
    """Parse translated or raw LinuxCNC G-code into inch-normalized preview 3D segments."""
    x = y = z = 0.0
    motion = 0  # 0 rapid, 1 linear, 2 cw, 3 ccw
    plane = 17
    abs_mode = True
    arc_abs_mode = False
    units_scale = 1.0  # 1.0 for G20 inch, 1.0/25.4 for G21 mm
    cur_tool = 0
    wcs_offsets: dict[int, tuple[float, float, float]] = {i: (0.0, 0.0, 0.0) for i in range(1, 10)}
    g92_offset: tuple[float, float, float] = (0.0, 0.0, 0.0)
    g52_offset: tuple[float, float, float] = (0.0, 0.0, 0.0)
    active_wcs = 1
    active_cycle: int | None = None
    cyc_z = 0.0
    cyc_r = 0.1
    cyc_q = 0.0
    retract_mode = 98
    cyc_init_z = 0.0
    in_sub_def = 0
    mach_axes = [False, False, False]
    segs: list[Segment] = []

    _WCS_GCODES = {
        54.0: 1,
        55.0: 2,
        56.0: 3,
        57.0: 4,
        58.0: 5,
        59.0: 6,
        59.1: 7,
        59.2: 8,
        59.3: 9,
    }
    _CYCLE_GCODES = {73.0, 81.0, 82.0, 83.0, 84.0, 85.0, 86.0, 87.0, 88.0, 89.0}

    for lno, raw_line in enumerate(gcode_text.splitlines(), 1):
        # a straight move that only says where to: a program over curved faces has hundreds of thousands of them
        if abs_mode and active_cycle is None and not in_sub_def and not any(mach_axes) and (sm := _SHORT_MOVE_RE.fullmatch(raw_line)) and (motion == 1 or sm[1]):
            motion = 1
            nx, ny, nz = (was if v is None else float(v) * units_scale for v, was in zip(sm.groups()[1:], (x, y, z)))
            if abs(nx - x) > 1e-6 or abs(ny - y) > 1e-6 or abs(nz - z) > 1e-6:
                dx_o, dy_o, dz_o = (a + b + c for a, b, c in zip(wcs_offsets[active_wcs], g92_offset, g52_offset))
                segs.append(_seg(x + dx_o, y + dy_o, z + dz_o, nx + dx_o, ny + dy_o, nz + dz_o, "feed", lno))
            x, y, z = nx, ny, nz
            continue
        clean = _COMMENT_RE.sub("", raw_line).strip()
        if not clean or clean.startswith(";"):
            continue
        semi = clean.find(";")
        if semi >= 0:
            clean = clean[:semi].strip()
        if not clean:
            continue

        if _OSUB_DEF_RE.match(clean):
            in_sub_def += 1
            continue
        if _OENDSUB_RE.match(clean):
            in_sub_def = max(0, in_sub_def - 1)
            continue
        if in_sub_def > 0:
            continue

        om = _OCALL_RE.search(clean)
        if om:
            sub_name = om.group(1)
            raw_args = _PARAM_RE.findall(om.group(2))
            num_args: list[float] = []
            valid = True
            tbl_dia = (
                float(tool_diameters[cur_tool])
                if (tool_diameters and cur_tool in tool_diameters and float(tool_diameters[cur_tool]) > 0)
                else 0.0
            )
            tool_dia_u = (tbl_dia / units_scale) if tbl_dia > 0.0 else (0.25 / units_scale)
            sub_tool_dia = (tbl_dia / units_scale) if tbl_dia > 0.0 else 0.0
            for a in raw_args:
                try:
                    num_args.append(_eval_ngc_arg(a, tool_dia=tool_dia_u))
                except Exception:
                    valid = False
                    break
            if valid:
                ux, uy, uz = x / units_scale, y / units_scale, z / units_scale
                sub_segs, nx_u, ny_u, nz_u = _preview_dp_subroutine(
                    sub_name,
                    num_args,
                    ux,
                    uy,
                    uz,
                    lno,
                    default_step=0.20 / units_scale,
                    tool_dia=sub_tool_dia,
                )
                x, y, z = nx_u * units_scale, ny_u * units_scale, nz_u * units_scale
                ox, oy, oz = wcs_offsets[active_wcs]
                gx, gy, gz = g92_offset
                lx, ly, lz = g52_offset
                segs.extend(_offset_segs(sub_segs, ox + gx + lx, oy + gy + ly, oz + gz + lz, scale=units_scale))
                mach_axes = [False, False, False]
            continue

        if re.match(r"^o(?:\d+|<[^>]+>)", clean, re.I):
            continue

        words: list[tuple[str, float]] = [
            (m.group(1).upper(), float(m.group(2)))
            for m in _WORD_RE.finditer(clean)
        ]
        if not words:
            continue

        for k, v in words:
            if k == "T":
                cur_tool = max(0, int(round(v)))

        has_axis = any(k in ("X", "Y", "Z") for k, _ in words)
        g_codes = [round(v, 2) for k, v in words if k == "G"]
        prev_cycle = active_cycle
        new_cycle: int | None = None
        for g in g_codes:
            if g in (0.0, 1.0, 2.0, 3.0):
                motion = int(g)
                active_cycle = None
            elif g == 80.0:
                active_cycle = None
            elif g in _CYCLE_GCODES:
                new_cycle = int(g)
                active_cycle = new_cycle
            elif g in (17.0, 18.0, 19.0):
                plane = int(g)
            elif g == 20.0:
                units_scale = 1.0
            elif g == 21.0:
                units_scale = 1.0 / 25.4
            elif g == 90.0:
                abs_mode = True
            elif g == 91.0:
                abs_mode = False
            elif g == 90.1:
                arc_abs_mode = True
            elif g == 91.1:
                arc_abs_mode = False
            elif g == 98.0:
                retract_mode = 98
            elif g == 99.0:
                retract_mode = 99
            elif g in _WCS_GCODES:
                old_ox, old_oy, old_oz = wcs_offsets[active_wcs]
                gx, gy, gz = g92_offset
                lx, ly, lz = g52_offset
                mx, my, mz = x + old_ox + gx + lx, y + old_oy + gy + ly, z + old_oz + gz + lz
                active_wcs = _WCS_GCODES[g]
                new_ox, new_oy, new_oz = wcs_offsets[active_wcs]
                x, y, z = mx - new_ox - gx - lx, my - new_oy - gy - ly, mz - new_oz - gz - lz

        if prev_cycle is None and active_cycle is not None:
            cyc_init_z = z

        if 10.0 in g_codes:
            word_map = dict(words)
            l_val = round(word_map.get("L", 0.0), 1)
            if l_val in (2.0, 20.0) and "P" in word_map:
                raw_p = int(round(word_map["P"]))
                p_idx = active_wcs if raw_p == 0 else max(1, min(9, raw_p))
                wx, wy, wz = wcs_offsets[p_idx]
                old_cur = wcs_offsets[active_wcs]
                if l_val == 2.0:
                    new_off = (
                        word_map["X"] * units_scale if "X" in word_map else wx,
                        word_map["Y"] * units_scale if "Y" in word_map else wy,
                        word_map["Z"] * units_scale if "Z" in word_map else wz,
                    )
                else:
                    gx, gy, gz = g92_offset
                    lx, ly, lz = g52_offset
                    mx_c = x + old_cur[0] + gx + lx
                    my_c = y + old_cur[1] + gy + ly
                    mz_c = z + old_cur[2] + gz + lz
                    new_off = (
                        mx_c - word_map["X"] * units_scale - gx - lx if "X" in word_map else wx,
                        my_c - word_map["Y"] * units_scale - gy - ly if "Y" in word_map else wy,
                        mz_c - word_map["Z"] * units_scale - gz - lz if "Z" in word_map else wz,
                    )
                wcs_offsets[p_idx] = new_off
                if p_idx == active_wcs:
                    x += old_cur[0] - new_off[0]
                    y += old_cur[1] - new_off[1]
                    z += old_cur[2] - new_off[2]
            continue

        ox, oy, oz = wcs_offsets[active_wcs]
        gx, gy, gz = g92_offset
        lx, ly, lz = g52_offset
        if 52.0 in g_codes:
            mx, my, mz = x + ox + gx + lx, y + oy + gy + ly, z + oz + gz + lz
            wmap = dict(words)
            if "X" in wmap:
                lx = wmap["X"] * units_scale
            if "Y" in wmap:
                ly = wmap["Y"] * units_scale
            if "Z" in wmap:
                lz = wmap["Z"] * units_scale
            g52_offset = (lx, ly, lz)
            x, y, z = mx - ox - gx - lx, my - oy - gy - ly, mz - oz - gz - lz
            continue
        if 92.0 in g_codes:
            mx, my, mz = x + ox + gx + lx, y + oy + gy + ly, z + oz + gz + lz
            wmap = dict(words)
            if "X" in wmap:
                x = wmap["X"] * units_scale
                gx = mx - ox - lx - x
            if "Y" in wmap:
                y = wmap["Y"] * units_scale
                gy = my - oy - ly - y
            if "Z" in wmap:
                z = wmap["Z"] * units_scale
                gz = mz - oz - lz - z
            g92_offset = (gx, gy, gz)
            continue
        if any(g in (92.1, 92.2) for g in g_codes):
            mx, my, mz = x + ox + gx + lx, y + oy + gy + ly, z + oz + gz + lz
            g92_offset = (0.0, 0.0, 0.0)
            x, y, z = mx - ox - lx, my - oy - ly, mz - oz - lz
            continue
        if 92.3 in g_codes:
            continue

        if 53.0 in g_codes:
            mx0, my0, mz0 = x + ox + gx + lx, y + oy + gy + ly, z + oz + gz + lz
            mx1, my1, mz1 = mx0, my0, mz0
            s_mach = (mach_axes[0], mach_axes[1], mach_axes[2])
            e_mach = [mach_axes[0], mach_axes[1], mach_axes[2]]
            for k, v in words:
                sv = v * units_scale
                if k == "X":
                    mx1 = sv if abs_mode else mx0 + sv
                    if abs_mode:
                        e_mach[0] = True
                elif k == "Y":
                    my1 = sv if abs_mode else my0 + sv
                    if abs_mode:
                        e_mach[1] = True
                elif k == "Z":
                    mz1 = sv if abs_mode else mz0 + sv
                    if abs_mode:
                        e_mach[2] = True
            e_tup = (e_mach[0], e_mach[1], e_mach[2])
            if has_axis and (abs(mx1 - mx0) > 1e-6 or abs(my1 - my0) > 1e-6 or abs(mz1 - mz0) > 1e-6):
                kind = "rapid" if motion == 0 else "feed"
                segs.append(
                    _seg(
                        mx0, my0, mz0, mx1, my1, mz1, kind, lno,
                        is_machine=any(s_mach) or any(e_tup),
                        start_mach=s_mach,
                        end_mach=e_tup,
                    )
                )
                x, y, z = mx1 - ox - gx - lx, my1 - oy - gy - ly, mz1 - oz - gz - lz
            mach_axes = e_mach
            continue

        if active_cycle is not None:
            wmap = dict(words)
            if "R" in wmap:
                cyc_r = (wmap["R"] * units_scale) if abs_mode else (z + wmap["R"] * units_scale)
            if "Q" in wmap:
                cyc_q = wmap["Q"] * units_scale
            if "Z" in wmap:
                cyc_z = (wmap["Z"] * units_scale) if abs_mode else (cyc_r + wmap["Z"] * units_scale)
            l_cnt = max(0, int(round(wmap["L"]))) if "L" in wmap else 1
            if l_cnt > 0 and has_axis:
                r2_eff = max(cyc_init_z, cyc_r) if retract_mode == 98 else cyc_r
                dx_h = (wmap["X"] * units_scale) if "X" in wmap else 0.0
                dy_h = (wmap["Y"] * units_scale) if "Y" in wmap else 0.0
                for rep_i in range(min(l_cnt, 100)):
                    hx = (dx_h if "X" in wmap else x) if abs_mode else (x + dx_h)
                    hy = (dy_h if "Y" in wmap else y) if abs_mode else (y + dy_h)
                    c_segs: list[Segment] = []
                    cyc_code = {73: 3, 83: 3, 84: 4, 85: 5, 89: 5}.get(active_cycle, 1)
                    nx_c, ny_c, nz_c = _emit_hole_plunge(
                        c_segs, x, y, z, hx, hy, cyc_z, cyc_r, r2_eff, lno, cyc=cyc_code, peck=(cyc_q, 0.01, active_cycle == 73)
                    )
                    segs.extend(_offset_segs(c_segs, ox + gx + lx, oy + gy + ly, oz + gz + lz))
                    x, y, z = nx_c, ny_c, nz_c
                mach_axes = [False, False, False]
            continue

        nx, ny, nz = x, y, z
        iv = jv = kv = 0.0
        r_word: float | None = None
        s_mach = (mach_axes[0], mach_axes[1], mach_axes[2])
        e_mach = [mach_axes[0], mach_axes[1], mach_axes[2]]
        cmd_x = cmd_y = cmd_z = False
        for k, v in words:
            sv = v * units_scale
            if k == "X":
                nx = sv if abs_mode else x + sv
                cmd_x = True
                if abs_mode:
                    e_mach[0] = False
            elif k == "Y":
                ny = sv if abs_mode else y + sv
                cmd_y = True
                if abs_mode:
                    e_mach[1] = False
            elif k == "Z":
                nz = sv if abs_mode else z + sv
                cmd_z = True
                if abs_mode:
                    e_mach[2] = False
            elif k == "I":
                iv = sv
            elif k == "J":
                jv = sv
            elif k == "K":
                kv = sv
            elif k == "R":
                r_word = sv

        has_ijk = any(k in ("I", "J", "K") for k, _ in words)
        if not has_axis and not (motion in (2, 3) and has_ijk):
            continue

        if motion in (2, 3):
            if plane == 17:
                e_mach[0] = False
                e_mach[1] = False
            elif plane == 18:
                e_mach[0] = False
                e_mach[2] = False
            else:
                e_mach[1] = False
                e_mach[2] = False

        dx_o, dy_o, dz_o = ox + gx + lx, oy + gy + ly, oz + gz + lz
        e_tup = (e_mach[0], e_mach[1], e_mach[2])
        any_mach = any(s_mach) or any(e_tup)
        if motion == 0:
            if abs(nx - x) > 1e-6 or abs(ny - y) > 1e-6 or abs(nz - z) > 1e-6:
                segs.append(
                    _seg(
                        x + dx_o, y + dy_o, z + dz_o, nx + dx_o, ny + dy_o, nz + dz_o,
                        "rapid", lno, is_machine=any_mach, start_mach=s_mach, end_mach=e_tup,
                    )
                )
        elif motion == 1:
            if abs(nx - x) > 1e-6 or abs(ny - y) > 1e-6 or abs(nz - z) > 1e-6:
                segs.append(
                    _seg(
                        x + dx_o, y + dy_o, z + dz_o, nx + dx_o, ny + dy_o, nz + dz_o,
                        "feed", lno, is_machine=any_mach, start_mach=s_mach, end_mach=e_tup,
                    )
                )
        elif motion in (2, 3):
            arc_segs = _arc_segments(
                x, y, z, nx, ny, nz, iv, jv, kv, plane, motion == 2, lno,
                arc_abs=arc_abs_mode, r_word=r_word,
                turns=max(1, int(round(next((v for k, v in words if k == "P"), 1.0)))),
            )
            segs.extend(_offset_segs(arc_segs, dx_o, dy_o, dz_o))

        mach_axes = e_mach
        x, y, z = nx, ny, nz

    return segs


_DP_LINE_HINT_RE = re.compile(
    r"^\s*(?:/\s*)?(?:N\s*(?:\d+(?:\.\d*)?|\.\d+)\s*)?\(\s*[0-9CESPRTGMX]\s*/?\s*\)",
    re.IGNORECASE,
)


def _looks_like_dp_text(text: str) -> bool:
    for ln in text.splitlines()[:25]:
        if _DP_LINE_HINT_RE.match(ln):
            return True
    return False


def load_program_segments(path: str | os.PathLike, units: str = "inch") -> tuple[list[Segment], str]:
    """Load either a .dp or .ngc program and return (segments, display_source_text)."""
    p = Path(path)
    try:
        text = p.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return [], ""
    if p.suffix.lower() == ".dp" or _looks_like_dp_text(text):
        arg_units, extra = parse_dp_sidecar_args(p)
        eff_units = arg_units or ("mm" if "metric" in p.name.lower() else units)
        try:
            res = translate(text, Options(units=eff_units, name=p.name, extra_offsets=extra))
        except Exception:
            return [], text
        if not res.ok:
            return [], text
        try:
            return parse_gcode_segments(res.gcode), text
        except Exception:
            return [], text
    try:
        return parse_gcode_segments(text), text
    except Exception:
        return [], text


def project_point(x: float, y: float, z: float, view: str) -> tuple[float, float]:
    """Project 3D machine coordinates into 2D screen-space axes (Y up before screen flip)."""
    v = view.upper()
    if v == "XZ":
        return x, z
    if v == "YZ":
        return y, z
    if v == "ISO":
        # Match LinuxCNC Gremlin mill-front perspective orientation (lat=-60, lon=335):
        # +X points right/slightly down, +Y points up/right, +Z points straight up.
        px = 0.90630779 * x + 0.42261826 * y
        py = -0.21130913 * x + 0.45315389 * y + 0.86602540 * z
        return px, py
    return x, y
