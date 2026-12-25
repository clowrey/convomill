"""Dynamic button tooltips & on-click block reason popovers for ConvoMill GTK3 UIs.

Keeps pure state-evaluation logic (`unhomed_axes`, `action_block_reason`,
`action_tooltip`) free of top-level GTK imports so unit tests run headlessly.
"""
from __future__ import annotations

import sys
from pathlib import Path
from typing import TYPE_CHECKING

import folders

if TYPE_CHECKING:
    from lcnc_backend import MachineState


def unhomed_axes(state: MachineState) -> list[str]:
    """Return axis letters that are not yet homed."""
    return [ax for ax, ok in zip(("X", "Y", "Z"), state.homed) if not ok]


def action_block_reason(
    action: str,
    state: MachineState,
    *,
    has_selection: bool = True,
    extra: str = "",
    dry_run: bool = False,
    dry_run_active: bool = False,
    dry_run_paused: bool = False,
) -> str | None:
    """Return a concise human reason why `action` will do nothing right now, or None."""
    act = (action or "").lower()

    if act == "selection":
        if not has_selection:
            return extra or "Select an item in the list first"
        return None

    if act == "cycle_start":
        if dry_run:
            if not state.program_file:
                return "No program loaded — load a .dp or .ngc file first"
            if dry_run_active and not dry_run_paused:
                return "Simulation is already running (press MOTION STOP or RESET)"
            return None
        if state.estop:
            return "E-STOP is active — release E-STOP and click POWER"
        if not state.machine_on:
            return "Machine power is OFF — click POWER"
        if not state.all_homed:
            missing = ", ".join(unhomed_axes(state)) or "X, Y, Z"
            return f"Axes not homed ({missing}) — click HOME first"
        if state.tool_change:
            return None
        if not state.program_file:
            return "No program loaded — load a .dp or .ngc file first"
        if state.interp_state != "IDLE" and not state.paused:
            return "Program is already running (MOTION STOP to hold, RESET to abort)"
        return None

    if act == "motion_stop":
        if dry_run_active:
            if dry_run_paused:
                return "Simulation held — press CYCLE START to resume or RESET"
            return None
        if state.paused:
            return "Already held — press CYCLE START to resume or RESET to abort"
        if state.interp_state == "IDLE" and state.feed_rate <= 1e-3:
            return "No active motion to stop"
        return None

    if act == "rewind":
        if not state.program_file and state.interp_state == "IDLE":
            return "No program loaded or running"
        return None

    if act == "home_all":
        if state.estop:
            return "E-STOP is active — release E-STOP and click POWER"
        if not state.machine_on:
            return "Machine power is OFF — click POWER"
        if state.interp_state != "IDLE":
            return "Cannot home while a program is running — press RESET first"
        return None

    if act in ("jog", "mpg"):
        if state.estop:
            return "E-STOP is active — release E-STOP and click POWER"
        if not state.machine_on:
            return "Machine power is OFF — click POWER"
        if state.interp_state != "IDLE":
            return "Cannot jog while a program is running"
        ax_hint = (extra or "").strip().upper()
        ax_letter = ax_hint[0] if ax_hint else ""
        if ax_letter and state.overtravel:
            ov_toks = set(state.overtravel.upper().split())
            if ax_hint.endswith(("+", "-")):
                if ax_hint in ov_toks or ax_letter in ov_toks:
                    return f"{ax_letter} axis is in overtravel ({state.overtravel}) — jog away from limit"
            elif any(t == ax_letter or t.startswith(ax_letter) for t in ov_toks):
                return f"{ax_letter} axis is in overtravel ({state.overtravel}) — jog away from limit"
        return None

    if act in ("spindle", "coolant"):
        if state.estop:
            return "E-STOP is active — release E-STOP and click POWER"
        if not state.machine_on:
            return "Machine power is OFF — click POWER"
        if act == "spindle" and state.interp_state != "IDLE" and not state.paused:
            # Stopping or reversing the spindle under a running program drags the tool through
            # the part. Hold first (MOTION STOP), then change the selector.
            return "Spindle selector is locked while a program runs — press MOTION STOP first"
        return None

    if act in ("mdi", "probe", "zero"):
        if state.estop:
            return "E-STOP is active — release E-STOP and click POWER"
        if not state.machine_on:
            return "Machine power is OFF — click POWER"
        if state.interp_state != "IDLE":
            return "Cannot run MDI / touch-off while a program is executing"
        return None

    return None


def action_tooltip(
    action: str,
    state: MachineState,
    default_tip: str,
    *,
    has_selection: bool = True,
    extra: str = "",
    dry_run: bool = False,
    dry_run_active: bool = False,
    dry_run_paused: bool = False,
) -> str:
    """Return 'Blocked: <reason>' when blocked, otherwise `default_tip`."""
    reason = action_block_reason(
        action,
        state,
        has_selection=has_selection,
        extra=extra,
        dry_run=dry_run,
        dry_run_active=dry_run_active,
        dry_run_paused=dry_run_paused,
    )
    if reason:
        return f"Blocked: {reason}"
    if (action or "").lower() == "cycle_start":
        if dry_run:
            return "Dry-run software simulation on CRT & 3D preview (zero machine motion)"
        if getattr(state, "tool_change", False):
            tnum = int(getattr(state, "tool_change_number", 0) or 0)
            if tnum > 0:
                return f"Tool change required: insert T{tnum} and press CYCLE START to resume"
            return "Tool change required: remove tool and press CYCLE START to resume"
    return default_tip


def next_required_actions(
    state: MachineState,
    *,
    dry_run: bool = False,
    dry_run_active: bool = False,
    dry_run_paused: bool = False,
    crt_mode: str = "",
) -> tuple[set[str], str]:
    """Return (highlighted action IDs, short guidance banner) needed before/to run code."""
    del crt_mode  # Conventional RUN works directly without gating on CRT page mode
    if dry_run:
        if not state.program_file:
            return ({"open_file", "catalog"}, "SIMULATE • LOAD PROGRAM")
        if dry_run_active and dry_run_paused:
            return ({"cycle_start"}, "SIMULATE • HELD (CYCLE START)")
        if dry_run_active:
            return (set(), "SIMULATE • RUNNING (NO MOTION)")
        return ({"cycle_start"}, "SIMULATE • READY (CYCLE START)")
    if state.estop:
        return ({"estop", "servo_on"}, "E-STOP • RELEASE, THEN POWER")
    if not state.machine_on:
        return ({"servo_on"}, "POWER OFF • PRESS POWER")
    if state.overtravel:
        ov_toks = state.overtravel.upper().split()
        acts: set[str] = set()
        for tok in ov_toks:
            if tok in ("X+", "Y+", "Z+"):
                acts.add(f"jog:{tok[0]}-")
            elif tok in ("X-", "Y-", "Z-"):
                acts.add(f"jog:{tok[0]}+")
            elif tok in ("X", "Y", "Z"):
                acts.add(f"jog:{tok}")
        if not acts:
            ov = state.overtravel.upper()
            acts = {f"jog:{ax}" for ax in ("X", "Y", "Z") if ax in ov}
        return (acts, f"LIVE • JOG OFF {state.overtravel.strip()} LIMIT")
    if not state.all_homed:
        missing = "".join(unhomed_axes(state)) or "XYZ"
        return ({"home_all"}, f"NOT HOMED ({missing}) • PRESS HOME")
    if getattr(state, "tool_change", False):
        tnum = int(getattr(state, "tool_change_number", 0) or 0)
        lbl = f"TOOL CHANGE • INSERT T{tnum}, CYCLE START" if tnum > 0 else "TOOL CHANGE • REMOVE TOOL, CYCLE START"
        return ({"cycle_start"}, lbl)
    if state.paused:
        return ({"cycle_start"}, "LIVE • HELD (CYCLE START)")
    if not state.program_file:
        return ({"open_file", "catalog"}, "LIVE • LOAD PROGRAM")
    if state.interp_state == "IDLE":
        return ({"cycle_start"}, "LIVE • READY (CYCLE START)")
    return (set(), "LIVE • RUNNING")


def live_run_checklist(
    state: MachineState,
    *,
    crt_mode: str = "",
    dry_run: bool = False,
) -> list[tuple[str, str, str]]:
    """Return 4-stage live-run checklist: `(step_id, label, status)` where status in done|next|wait|run|sim."""
    servo_ok = bool(state.machine_on and not state.estop)
    home_ok = bool(state.all_homed)
    mode_u = (crt_mode or "").strip().upper()
    run_mode_ok = mode_u in ("", "AUTO", "SINGLE", "START", "JOG", "LEARN")
    auto_ok = bool((not dry_run) and state.program_file and run_mode_ok)

    servo_st = "done" if servo_ok else "next"
    home_st = "done" if home_ok else ("next" if servo_ok else "wait")
    if dry_run:
        auto_lbl, auto_st = "3 DRY SIM", "sim"
    elif auto_ok:
        auto_lbl, auto_st = "✓ AUTO", "done"
    elif servo_ok and home_ok:
        auto_lbl, auto_st = "3 AUTO", "next"
    else:
        auto_lbl, auto_st = "3 AUTO", "wait"

    if state.interp_state != "IDLE" or state.paused or state.tool_change:
        run_lbl = "⏸ HOLD" if (state.paused or state.tool_change) else "▶ RUN"
        run_st = "run"
    elif not dry_run and servo_ok and home_ok and auto_ok:
        run_lbl, run_st = "4 CYCLE", "next"
    else:
        run_lbl, run_st = "4 CYCLE", "wait"

    return [
        ("servo", "✓ SERVO" if servo_ok else "1 SERVO", servo_st),
        ("home", "✓ HOME" if home_ok else "2 HOME", home_st),
        ("auto", auto_lbl, auto_st),
        ("run", run_lbl, run_st),
    ]


_POPOVER_CSS = """
popover.dp-reason-popover,
popover.background.dp-reason-popover {
    background-image: none;
    background-color: #18202c;
    color: #f8fafc;
    border: 1px solid #f59e0b;
    border-radius: 6px;
    padding: 0;
}
popover.dp-reason-popover > box {
    background-color: transparent;
    padding: 6px 10px;
}
popover.dp-reason-popover label {
    color: #f8fafc;
    background-color: transparent;
    font-family: "DejaVu Sans", sans-serif;
    font-size: 12px;
}
tooltip, tooltip.background {
    background-image: none;
    background-color: #18202c;
    color: #f8fafc;
    border: 1px solid #475569;
    border-radius: 4px;
}
tooltip label {
    color: #f8fafc;
}
"""
_CSS_INSTALLED = False


def _ensure_popover_css() -> None:
    """Install dark popover + tooltip CSS once on the active GDK screen."""
    global _CSS_INSTALLED
    if _CSS_INSTALLED:
        return
    try:
        import gi
        gi.require_version("Gdk", "3.0")
        gi.require_version("Gtk", "3.0")
        from gi.repository import Gdk, Gtk
        screen = Gdk.Screen.get_default()
        if screen is None:
            return
        prov = Gtk.CssProvider()
        from phosphor_theme import themed_css
        prov.load_from_data(themed_css(_POPOVER_CSS).encode("utf-8"))
        Gtk.StyleContext.add_provider_for_screen(
            screen, prov, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION
        )
        _CSS_INSTALLED = True
    except Exception:
        pass


def set_label_if_changed(btn, text: str) -> bool:
    """Update a GTK button's label only when text changed to avoid 10 Hz relayouts."""
    if btn.get_label() == text:
        return False
    btn.set_label(text)
    return True


def set_text_if_changed(lbl, text: str) -> bool:
    """Update a GTK label's text only when text changed to avoid 10 Hz relayouts."""
    if lbl.get_text() == text:
        return False
    lbl.set_text(text)
    return True


def set_css_class(widget, cls: str, active: bool) -> None:
    """Add or remove a GTK style class only when its state actually flips."""
    sc = widget.get_style_context()
    has = sc.has_class(cls)
    if active and not has:
        sc.add_class(cls)
    elif not active and has:
        sc.remove_class(cls)


def set_tooltip_if_changed(widget, text: str) -> None:
    """Update a GTK widget's tooltip only when its text changed (low 10 Hz cost)."""
    norm = text or None
    if getattr(widget, "_dp_active_popover", None) is not None:
        widget._dp_last_tip = norm
        return
    if getattr(widget, "_dp_last_tip", None) != norm or (bool(norm) and not widget.get_has_tooltip()):
        widget._dp_last_tip = norm
        widget.set_tooltip_text(norm)


def show_reason_popover(widget, message: str, duration_ms: int = 2600) -> None:
    """Show a non-modal dark-amber GTK3 popover anchored to `widget`, auto-hiding cleanly."""
    if not message:
        return
    try:
        import gi
        gi.require_version("Gdk", "3.0")
        gi.require_version("Gtk", "3.0")
        from gi.repository import GLib, Gtk
    except Exception:
        return

    if not widget.get_realized() or not widget.get_visible() or not widget.get_mapped():
        return

    _ensure_popover_css()

    # Preserve hover tooltip text and suppress native tooltip while click popover is up
    existing_tip = getattr(widget, "_dp_last_tip", None) or widget.get_tooltip_text()
    if existing_tip:
        widget._dp_last_tip = existing_tip
    widget.set_has_tooltip(False)

    prev_pop = getattr(widget, "_dp_active_popover", None)
    prev_tid = getattr(widget, "_dp_popover_timer", 0)
    if prev_tid:
        try:
            GLib.source_remove(prev_tid)
        except Exception:
            pass
        widget._dp_popover_timer = 0
    pop = Gtk.Popover()
    pop.get_style_context().add_class("dp-reason-popover")
    pop.set_relative_to(widget)
    pop.set_modal(False)
    pos = Gtk.PositionType.TOP
    try:
        top_win = widget.get_toplevel()
        if top_win is not None and top_win.is_toplevel():
            coords = widget.translate_coordinates(top_win, 0, 0)
            win_h = top_win.get_allocated_height()
            if coords is not None and win_h > 0 and coords[1] < 0.22 * win_h:
                pos = Gtk.PositionType.BOTTOM
    except Exception:
        pass
    pop.set_position(pos)

    box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
    bang = Gtk.Label()
    bang.set_markup('<span foreground="#fbbf24" weight="bold">!</span>')
    bang.set_valign(Gtk.Align.CENTER)
    lbl = Gtk.Label(label=message)
    lbl.set_xalign(0.0)
    lbl.set_valign(Gtk.Align.CENTER)
    lbl.set_line_wrap(True)
    lbl.set_max_width_chars(46)
    box.pack_start(bang, False, False, 0)
    box.pack_start(lbl, True, True, 0)
    pop.add(box)
    box.show_all()

    widget._dp_active_popover = pop
    if prev_pop is not None:
        try:
            prev_pop.popdown()
            prev_pop.destroy()
        except Exception:
            pass
    pop.popup()

    def _cleanup_popover(*_args) -> None:
        tid = getattr(widget, "_dp_popover_timer", 0)
        if tid:
            try:
                GLib.source_remove(tid)
            except Exception:
                pass
            widget._dp_popover_timer = 0
        cur = getattr(widget, "_dp_active_popover", None)
        widget._dp_active_popover = None
        if cur is not None:
            try:
                cur.popdown()
                cur.destroy()
            except Exception:
                pass

    if not getattr(widget, "_dp_destroy_hooked", False):
        widget._dp_destroy_hooked = True
        widget.connect("destroy", _cleanup_popover)

    def _dismiss() -> bool:
        widget._dp_popover_timer = 0
        if getattr(widget, "_dp_active_popover", None) is pop:
            widget._dp_active_popover = None
            saved = getattr(widget, "_dp_last_tip", None)
            try:
                if saved:
                    widget.set_tooltip_text(saved)
            except Exception:
                pass
        try:
            pop.popdown()
            pop.destroy()
        except Exception:
            pass
        return False

    def _on_pop_closed(*_args) -> None:
        if getattr(widget, "_dp_active_popover", None) is not pop:
            return
        tid = getattr(widget, "_dp_popover_timer", 0)
        if tid:
            try:
                GLib.source_remove(tid)
            except Exception:
                pass
            widget._dp_popover_timer = 0
        widget._dp_active_popover = None
        saved = getattr(widget, "_dp_last_tip", None)
        try:
            if saved:
                widget.set_tooltip_text(saved)
        except Exception:
            pass
        GLib.idle_add(lambda p=pop: (p.destroy(), False)[1])

    pop.connect("closed", _on_pop_closed)
    widget._dp_popover_timer = GLib.timeout_add(max(400, int(duration_ms)), _dismiss)
