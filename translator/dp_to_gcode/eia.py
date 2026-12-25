"""EIA (ISO G-code) blocks: (E) events and plain EIA lines -> LinuxCNC (research-notes 2.11).

EIA moves go through the same transform stack as conversational events (Set Up shift,
mirror, Rotate, Repeat), so they are interpreted, not copied. Arc centres I J K are absolute
(research-notes 2.2). Canned cycles G81-G85 take R (1st reference plane), O (2nd reference
plane), K (peck) and L or P (dwell) and become dp_hole calls like the Position cycles.
"""

from __future__ import annotations

from . import emit as X
from . import events as E
from .diagnostics import TranslationError
from .state import Cycle

_KNOWN = set("GMXYZIJKRFSTEPDHNLO")
_PLANE_OF_G = {17: 0, 18: 2, 19: 1}   # G17 XY -> P0, G18 XZ -> P2, G19 YZ -> P1


def _gnum(w):
    v = round(w.value, 1)
    return int(v) if abs(v - round(v)) < 1e-9 else v


def eia_block(ex, blk):
    st = ex.state
    for c in blk.comments:
        if c:
            ex.emit(X.plain_comment(c))
    gs, ms, other = [], [], {}
    for w in blk.words:
        if w.letter == "N":
            continue
        if w.letter not in _KNOWN:
            ex.warn(blk, "EIA word %s is not known: ignored" % w)
            continue
        if w.letter == "G":
            gs.append(w)
        elif w.letter == "M":
            ms.append(w)
        else:
            if w.letter in other:
                ex.warn(blk, "%s given more than once: the last one counts" % w.letter)
            other[w.letter] = w
    gset = []
    for w in gs:
        g = _gnum(w)
        if g in E.EIA_G_IGNORED:
            ex.warn(blk, "EIA G%s ignored: %s" % (w.text, E.EIA_G_IGNORED[g]), once=("eia_g", g))
            continue
        if g not in E.EIA_G_CODES:
            raise TranslationError("EIA G%s is not supported" % w.text)
        gset.append(g)
    if len(gset) > 1:
        ex.warn(blk, "more than one G code in a block: translated, but the control's editor "
                "takes one G per event; loaded programs with G70G90 ran (research-notes 1.2)",
                once=("multi_g",))
    mset = []
    for w in ms:
        if abs(w.value - round(w.value)) > 1e-9:
            raise TranslationError("EIA M%s: M codes are whole numbers" % w.text)
        mset.append(int(round(w.value)))

    # units
    for g in gset:
        if g in (20, 70) and st.set_units("inch"):
            ex.emit("G20")
        elif g in (21, 71) and st.set_units("mm"):
            ex.emit("G21")
    # feed, speed, tool, work offset
    if "F" in other:
        if other["F"].value < 0:
            raise TranslationError("feed must be >= 0")
        st.feed = other["F"].value
    if "T" in other:
        tool, off = X.split_tool(other["T"])
        if 6 in mset:
            X.tool_change(ex, blk, tool, off)
            st.selected_off = None
        else:
            ex.emit("T%d" % tool)
            st.selected_tool = tool
            st.selected_off = off
    elif 6 in mset:
        if st.selected_tool is None:
            raise TranslationError("M6 without a tool number T")
        X.tool_change(ex, blk, st.selected_tool, st.selected_off)
        st.selected_off = None
    if "H" in other:
        hw = other["H"]
        if abs(hw.value - round(hw.value)) > 1e-9:
            raise TranslationError("H%s: tool length offset must be a whole number" % hw.text)
        X.set_length_offset(ex, int(round(hw.value)), blk)
    if "D" in other:
        dw = other["D"]
        if abs(dw.value - round(dw.value)) > 1e-9 or dw.value < 0:
            raise TranslationError("D%s: cutter diameter offset must be a whole number >= 0" % dw.text)
        st.d_offset = int(round(dw.value))
    if "E" in other:
        ew = other["E"]
        if abs(ew.value - round(ew.value)) > 1e-9 or ew.value < 0:
            raise TranslationError("E%s: fixture offset must be a whole number >= 0" % ew.text)
        X.work_offset(ex, blk, int(round(ew.value)))
    cancel_80 = [g for g in gset if g == 80]
    active_cycles = [g for g in gset if g in E.EIA_CYCLES]
    motion = [g for g in gset if g in (0, 1, 2, 3)]
    if len(motion) + len(active_cycles) > 1 or (cancel_80 and active_cycles):
        raise TranslationError("more than one motion code (G0-G3, G80-G85) in one block")
    has_axes_word = any(c in other for c in "XYZ")
    arc_words_present = any(c in other for c in "IJKR")
    defer_stop_m = bool(
        motion
        or active_cycles
        or cancel_80
        or has_axes_word
        or arc_words_present
        or (4 in gset)
        or any(g in (40, 41, 42) for g in gset)
    )
    parts = []
    if "S" in other:
        if other["S"].value < 0:
            raise TranslationError("spindle speed must be >= 0")
        st.rpm = other["S"].value
        parts.append("S%s" % X.fmt(st.rpm, "inch"))
    for m in mset:
        if m in (6, 0, 1, 2, 30) or (defer_stop_m and m in (5, 9)):
            continue
        X.mcode(ex, blk, m, parts)
        parts = []
    if parts:
        ex.emit(" ".join(parts))
    if cancel_80:
        st.eia_cycle = None
        st.eia_init_z = None
    eff_motion = motion[0] if motion else st.eia_motion
    # dwell: "L is equivalent to P for dwell entries" [post]
    dwell_w = other.get("P") or other.get("L")
    has_geom = any(c in other for c in "XYZIJK") or ("R" in other)
    is_arc_p = (
        4 not in gset and not active_cycles and (bool(motion) or st.eia_cycle is None)
        and "P" in other and "L" not in other and eff_motion in (2, 3) and has_geom
    )
    if 4 in gset:
        if dwell_w is None:
            raise TranslationError("G4 needs P or L (seconds)")
        if dwell_w.value < 0:
            raise TranslationError("G4 dwell must be >= 0")
        ex.emit("G4 P%s" % X.fmt(dwell_w.value, "inch"))
    elif is_arc_p:
        pv = other["P"].value
        if pv < 1 or abs(pv - round(pv)) > 1e-6:
            raise TranslationError("EIA arc P (turns) must be a positive integer")
    elif dwell_w is not None and not active_cycles and (st.eia_cycle is None or bool(motion)):
        ex.warn(blk, "%s without G4 or a drill cycle: ignored" % dwell_w)
    crc = [g for g in gset if g in (40, 41, 42)]
    if len(crc) > 1:
        raise TranslationError("more than one of G40/G41/G42 in one block")
    # modal settings
    defer_gplane = None
    for g in gset:
        if g in _PLANE_OF_G:
            if (st.crc or (crc and crc[0] in (41, 42))) and 40 not in gset and g != 17:
                raise TranslationError("cutter compensation is on: the plane cannot change")
            st.plane = _PLANE_OF_G[g]
            gplane = X.plane_gcode(st.xform(), st.plane)
            if gplane != st.out_plane:
                if 40 in gset and st.crc:
                    defer_gplane = gplane
                else:
                    ex.emit(gplane)
                    st.out_plane = gplane
        elif g == 90:
            st.eia_incremental = False
        elif g == 91:
            st.eia_incremental = True
        elif g in (98, 99):
            if 98 in gset and 99 in gset:
                raise TranslationError("more than one of G98/G99 in one block")
            prev_ret = st.eia_retract
            st.eia_retract = g
            if g != prev_ret and "O" not in other:
                st.eia_cyc.r2 = None
    if 92 in gset and (motion or active_cycles):
        raise TranslationError("G92 cannot be combined with motion or cycle G codes on the same block")
    if crc and crc[0] in (41, 42) and st.plane != 0:
        raise TranslationError("cutter compensation needs the XY plane (G17)")
    if motion:
        st.eia_motion = motion[0]
        st.eia_cycle = None
        st.eia_init_z = None
    ijk_arc = (st.eia_cycle is None and st.eia_motion in (2, 3) and any(c in other for c in "IJK"))
    if (motion or 80 in gset or active_cycles or ijk_arc or (st.eia_cycle is None and has_axes_word and 92 not in gset)) and st.cycle.cyc:
        # [guess] one modal cycle state: otherwise a later (0)X Y would drill a hole
        g_cause = (motion or active_cycles or ([80] if 80 in gset else [st.eia_motion if st.eia_motion is not None else 0]))[0]
        ex.warn(blk, "EIA G%d also ends the Position cycle G%d in LinuxCNC (note: on a real "
                "classic control ROM, EIA G0 does not cancel an active (0) drill cycle; program "
                "(0)G0 or G80 for portability)" % (g_cause, st.cycle.cyc),
                once=("eia_ends_cycle",))
        st.cycle = Cycle()
    prefix = X.crc_prefix(ex, blk, crc[0] - 40) if crc else ""

    # axis words: absolute, or deltas (G91 or a trailing /)
    in_canned_cycle = bool(
        (active_cycles and active_cycles[0] != 80)
        or (
            st.eia_cycle is not None
            and 4 not in gset
            and (has_axes_word or any(c in other for c in "ROKLP"))
        )
    )
    p = X.Params()
    deltas = {}
    for i, letter in enumerate("XYZ"):
        if letter in other:
            w = other[letter]
            v = w.value
            if letter == "Z" and 92 not in gset and in_canned_cycle and (st.eia_incremental or w.slash):
                deltas[2] = v
            elif (st.eia_incremental and 92 not in gset) or w.slash:
                deltas[i] = v
                base = st.prog[i]
                if base is None:
                    p.rel.add(letter.lower())
                else:
                    v = base + v
            p.v[letter.lower()] = v
            p.words[letter.lower()] = w
    has_axes = any(a in p for a in "xyz")

    if 92 in gset:
        _set_position(ex, blk, p)
    elif active_cycles:
        _start_cycle(ex, blk, active_cycles[0], other, p)
    elif st.eia_cycle is not None and 4 not in gset and (has_axes or any(c in other for c in "ROKLP")):
        _cycle_words(ex, blk, other, p)
        if has_axes:
            _drill(ex, blk, p)
    else:
        _move(ex, blk, other, p, deltas, prefix, has_axes)
    if defer_gplane and defer_gplane != st.out_plane:
        ex.emit(defer_gplane)
        st.out_plane = defer_gplane
    # spindle stop / coolant off after any motion on the same block, before program stops
    if defer_stop_m:
        for m in mset:
            if m in (5, 9):
                X.mcode(ex, blk, m, [])
    # stops and program end last
    for m in mset:
        if m in (0, 1, 2, 30):
            X.mcode(ex, blk, m, [])


def _move(ex, blk, other, p, deltas, prefix, has_axes):
    st = ex.state
    arc_words = [c for c in "IJKR" if c in other]
    if not (has_axes or (arc_words and st.eia_motion in (2, 3))):
        if prefix:
            ex.emit(prefix.strip())
        elif arc_words:
            ex.warn(blk, "%s without an arc move: ignored" % "/".join(arc_words))
        return
    if st.eia_motion is None:
        st.eia_motion = E.EIA_DEFAULT_MOTION
        ex.warn(blk, "EIA move with no G0/G1/G2/G3 in effect: moved as G%d [guess]"
                % st.eia_motion, once=("eia_default_motion",))
    if p.rel:
        if st.eia_motion in (2, 3):
            raise X.rel_error(p)
        missing = [a for i, a in enumerate("xyz") if a in p and i not in deltas]
        if missing:
            raise TranslationError("%s is absolute but %s is incremental from an unknown "
                                   "position: one move cannot mix them"
                                   % (p.words[missing[0]], p.words[sorted(p.rel)[0]]))
        if st.eia_motion == 1:
            X.need_feed(ex, p)
        X.rel_move(ex, blk, deltas, "G0" if st.eia_motion == 0 else "G1", prefix)
        return
    t, given = X.target(ex, p)
    if st.eia_motion == 0:
        if prefix:
            ex.emit(prefix.strip())
        X.rapid(ex, blk, t, X.settle_rapid(ex, blk, t, given), safe_order=False)
    elif st.eia_motion == 1:
        X.need_feed(ex, p)
        X.settle_feed(ex, blk, given)
        out, g = X.to_out(ex, t, given)
        if prefix.startswith(("G41", "G42")):
            xy_zero = all(
                not g[i] or (st.out[i] is not None and abs(out[i] - st.out[i]) < 1e-9)
                for i in (0, 1)
            )
            if xy_zero:
                z_moves = g[2] and (st.out[2] is None or abs(out[2] - st.out[2]) >= 1e-9)
                if z_moves:
                    X.note_motion(ex, blk)
                    ex.emit("G1%s%s" % (X.axis_words(ex, out, (False, False, True)), X.feed_word(ex)))
                ex.emit(prefix.strip())
                ex.warn(blk, "zero-XY move that turns compensation on: %s alone; the next XY move is "
                        "LinuxCNC's entry move (it must be longer than the tool radius)" % prefix.strip())
                X.commit(ex, t, given, out, g)
                return
        X.note_motion(ex, blk)
        ex.emit("%sG1%s%s" % (prefix, X.axis_words(ex, out, g), X.feed_word(ex)))
        X.commit(ex, t, given, out, g)
    else:
        if prefix:
            raise TranslationError("cutter compensation cannot start or end on an arc")
        if st.eia_incremental:
            raise TranslationError("EIA arc in G91 (incremental) mode: the centre convention "
                                   "is unknown; program the arc in G90")
        X.need_feed(ex, p)
        plane = st.plane
        cw = st.eia_motion == 2
        turns = int(round(other["P"].value)) if ("P" in other and "L" not in other) else 1
        if "R" in other:
            X.emit_arc(ex, blk, plane, cw, t, given, radius=other["R"].value, turns=turns)
        else:
            need = {0: "IJ", 1: "JK", 2: "IK"}[plane]
            missing = [c for c in need if c not in other]
            if missing:
                raise TranslationError("EIA arc needs %s (absolute centre) or R"
                                       % " and ".join(need))
            centre = list(t)
            for i, c in enumerate("IJK"):
                if c in other:
                    w = other[c]
                    if w.slash:
                        if st.prog[i] is None:
                            raise TranslationError(
                                "%s is incremental but the current %s position is unknown" % (w, "XYZ"[i])
                            )
                        centre[i] = w.value + st.prog[i]
                    else:
                        centre[i] = w.value
            X.emit_arc(ex, blk, plane, cw, t, given, centre=centre, turns=turns)


def _set_position(ex, blk, p):
    """G92: the given axes take these values where the tool stands (as Position G6)."""
    st = ex.state
    X.no_rel(p)
    t, given = X.target(ex, p)
    if not any(given):
        raise TranslationError("G92 needs X, Y or Z")
    out, g = X.to_out(ex, t, given)
    X.cancel_crc(ex, blk, "G92")
    st.eia_cycle = None
    st.eia_init_z = None
    ex.emit("G92" + X.axis_words(ex, out, g))
    X.commit(ex, t, given, out, g)


def _cycle_words(ex, blk, other, p):
    st = ex.state
    cyc = st.eia_cyc
    if st.eia_incremental:
        init_z = st.prog[2] if st.prog[2] is not None else st.eia_init_z
        if "R" in other:
            if init_z is None:
                raise TranslationError("incremental R in G91 canned cycle requires a known Z position")
            cyc.r1 = init_z + other["R"].value
        if "O" in other:
            if init_z is None:
                raise TranslationError("incremental O in G91 canned cycle requires a known Z position")
            cyc.r2 = init_z + other["O"].value
        if "z" in p:
            if cyc.r1 is None:
                raise TranslationError("incremental Z in G91 canned cycle requires an R plane")
            cyc.z = cyc.r1 + p["z"]
    else:
        init_z = st.prog[2] if st.prog[2] is not None else st.eia_init_z
        if "R" in other:
            w_r = other["R"]
            if w_r.slash:
                if init_z is None:
                    raise TranslationError("incremental R/ in canned cycle requires a known Z position")
                cyc.r1 = init_z + w_r.value
            else:
                cyc.r1 = w_r.value
        if "O" in other:
            w_o = other["O"]
            if w_o.slash:
                if init_z is None:
                    raise TranslationError("incremental O/ in canned cycle requires a known Z position")
                cyc.r2 = init_z + w_o.value
            else:
                cyc.r2 = w_o.value
        if "z" in p:
            if p.words["z"].slash:
                if cyc.r1 is None:
                    raise TranslationError("incremental Z/ in canned cycle requires an R plane")
                cyc.z = cyc.r1 + p["z"]
            else:
                cyc.z = p["z"]
    if "K" in other:
        cyc.peck = other["K"].value
        cyc.brk = 1 if other["K"].slash else 0
    dw = other.get("L") or other.get("P")
    if dw is not None:
        cyc.dwell = dw.value


def _start_cycle(ex, blk, g, other, p):
    st = ex.state
    if g == 80:
        st.eia_cycle = None
        st.eia_init_z = None
        return
    was_active = st.eia_cycle is not None
    if not was_active:
        st.eia_cyc = Cycle()
        st.eia_init_z = st.prog[2]
    elif st.eia_cycle != g:
        st.eia_cyc.dwell = 0.0
        st.eia_cyc.peck = 0.0
        st.eia_cyc.brk = 0
        st.eia_cyc.pclr = None
    st.eia_cycle = g
    st.eia_cyc.cyc = E.EIA_CYCLES[g]
    if st.eia_motion not in (0, 1):
        st.eia_motion = None
    _cycle_words(ex, blk, other, p)
    if any(a in p for a in "xyz"):
        _drill(ex, blk, p)


def _drill(ex, blk, p):
    st = ex.state
    X.no_rel(p)
    x = p["x"] if "x" in p else st.prog[0]
    y = p["y"] if "y" in p else st.prog[1]
    cyc = st.eia_cyc
    if cyc.r2 is None and st.eia_retract == 98 and st.eia_init_z is not None:
        r2 = max(cyc.r1, st.eia_init_z) if cyc.r1 is not None else st.eia_init_z
        eff_cyc = Cycle(**cyc.__dict__)
        eff_cyc.r2 = r2
    else:
        eff_cyc = cyc
    X.hole(ex, blk, x, y, eff_cyc)
