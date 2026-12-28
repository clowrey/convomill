"""late_order.py - an order that begins motion is good for the moment it was given, and not for one a few seconds later. Over a bad Wi-Fi link a press can hang in the air until somebody has
a hand in the machine, or has jogged on.

Every state and every ping that a page gets carries the service's own time ("t"), and with each request the page sends back the last one it has heard (X-Seen: page/link.js, page/login.js). So
no two clocks are compared: what is measured is how old the picture was that somebody pressed by, and the way of the request on top. Whoever sends no time, a script say, is not held up.
What stops the machine, or makes it slower, is never late."""
from __future__ import annotations

LATE_S = 3.5                # (while nothing changes a page hears something every 2 s: what is left is for the way)
_SETUP = {"zero_axis", "set_offset", "tool_zero", "tool_measure", "touch_edge", "keep_zero", "turn_zero"}         # they take the place where the axes stand now
_CYCLES = {"probe", "setter", "inspect"}


def begins(path: str, req: dict, feed=lambda: 0, rapid=lambda: 0) -> bool:
    """Does this order begin motion, switch something on, or take the place where the machine stands? feed(), rapid(): the overrides as they are"""
    act = str(req.get("action", "")).strip().lower()
    if path == "/api/cmd":
        cmd = str(req.get("cmd", "")).strip().lower()
        if cmd in ("feed", "rapid"):           # (from 0 up again it goes on; down is always good)
            try:
                return float(req.get("value")) > float((feed if cmd == "feed" else rapid)())
            except (TypeError, ValueError):
                return False
        return cmd in ("cycle_start", "home", "power")
    if path == "/api/jog":
        return act in ("step", "cont_start", "home", "go_home", "zero_axis") or (act == "spindle" and str(req.get("dir", "")).strip().upper() in ("CW", "CCW")) or (act == "coolant" and str(req.get("mode", "")).strip().upper() == "MAN")
    if path == "/api/mdi":
        return act == "run"
    if path == "/api/setup":
        return act in _SETUP or (act in _CYCLES and str(req.get("do", "")) in ("start", "there", "tip", "here"))
    if path == "/api/tools":
        return act == "load"
    if path == "/api/check":
        return req.get("do") in ("begin", "go", "zero")
    if path == "/api/classic":
        return str(req.get("key", "")).strip().upper() not in ("RESET", "MODE SELECT", "FAULT/STATUS", "CLEAR")
    return False


def why(seen, path: str, req: dict, now: float, feed=lambda: 0, rapid=lambda: 0) -> str:
    """What is said instead of doing it, or "". seen: the service's time as the page last heard it"""
    try:
        age = now - float(seen)
    except (TypeError, ValueError):
        return ""
    if not age > LATE_S or not begins(path, req, feed, rapid):
        return ""
    return f"Not done: this came {min(age, 999):.0f} s late, as the connection is slow. Look at the machine, then press again"
