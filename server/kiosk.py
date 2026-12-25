#!/usr/bin/env python3
"""Minimal full-screen WebKitGTK window for the ConvoMill web console (no browser, no tabs).

Uses the system WebKitGTK (libwebkit2gtk-4.1) through PyGObject: one window, one page, no address
bar, extensions or other processes beyond WebKit's own web and network processes.

  kiosk.py [URL] [--fullscreen] [--no-gpu] [--width W --height H]

Keys: F11 leaves or enters full screen. Out of full screen the window has its normal frame and
close button. Alt+F4 closes it in either state (a window manager shortcut, not handled here).
When LinuxCNC started this window (display.sh), closing it shuts LinuxCNC down.
"""
from __future__ import annotations

import argparse
import os
import sys

try:
    import gi

    gi.require_version("Gtk", "3.0")
    gi.require_version("Gdk", "3.0")
    gi.require_version("WebKit2", "4.1")
    from gi.repository import Gdk, Gtk, WebKit2
except (ImportError, ValueError) as exc:
    sys.exit(f"kiosk.py: a window can't open here ({exc}). It needs: sudo apt install python3-gi gir1.2-gtk-3.0 gir1.2-webkit2-4.1")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="ConvoMill web console window")
    ap.add_argument("url", nargs="?", default="http://127.0.0.1:8090/")
    ap.add_argument("--fullscreen", action="store_true")
    ap.add_argument("--width", type=int, default=1920)
    ap.add_argument("--height", type=int, default=1080)
    ap.add_argument("--no-gpu", action="store_true", help="no accelerated compositing and no WebGL (2D canvas preview)")
    ap.add_argument("--gpu", action="store_true", help="force the GPU path even without a usable render node")
    args = ap.parse_args(argv)
    # Without a usable GPU render node (e.g. WSL), WebGL falls back to software rendering, which
    # measured ~280 % CPU while a program ran; the 2D canvas preview stays around 10 %.
    if not args.gpu and not os.access("/dev/dri/renderD128", os.R_OK | os.W_OK):
        args.no_gpu = True

    win = Gtk.Window(title="ConvoMill Console (web)")
    win.set_default_size(args.width, args.height)
    settings = WebKit2.Settings(
        enable_developer_extras=False,
        enable_webgl=not args.no_gpu,
        hardware_acceleration_policy=(WebKit2.HardwareAccelerationPolicy.NEVER if args.no_gpu
                                      else WebKit2.HardwareAccelerationPolicy.ALWAYS),
        enable_back_forward_navigation_gestures=False,
    )
    ctx = WebKit2.WebContext.get_default()
    ctx.set_cache_model(WebKit2.CacheModel.DOCUMENT_VIEWER)   # smallest cache: one local page
    view = WebKit2.WebView.new_with_context(ctx)
    view.set_settings(settings)
    view.connect("context-menu", lambda *_a: True)            # no right-click browser menu
    view.load_uri(args.url)
    win.add(view)
    win.connect("destroy", Gtk.main_quit)

    # F11: the way out of the full-screen window. The window's handler runs before the page's.
    state = {"full": False}

    def on_state(_w, ev):
        state["full"] = bool(ev.new_window_state & Gdk.WindowState.FULLSCREEN)
        return False

    def on_key(_w, ev):
        if ev.keyval != Gdk.KEY_F11:
            return False
        if state["full"]:
            win.unfullscreen()
        else:
            win.fullscreen()
        return True

    win.connect("window-state-event", on_state)
    win.connect("key-press-event", on_key)
    win.show_all()
    if args.fullscreen:
        win.fullscreen()
    Gtk.main()
    return 0


if __name__ == "__main__":
    sys.exit(main())
