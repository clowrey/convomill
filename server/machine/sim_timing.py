"""Real-time speeds for the graphics simulation (SIMULATE / TM3 dry run).

The preview segments carry only geometry and the G-code line they came from. This works out the
speed each one would really run at, so that SIMULATE at 100 % takes as long as the cut:

- feed moves: the F in effect on that line (modal, G20/G21 aware). For a ConvoMill canned cycle
  (``o<dp_xxx> call [...]``) the feed is the argument the subroutine reads as ``#<f>`` and, for
  straight plunges, ``#<fp>`` (each linuxcnc/subroutines/dp_*.ngc declares them as ``#<f> = #N``);
- rapids: the machine's ``[TRAJ] MAX_LINEAR_VELOCITY`` from the INI;
- everything capped at that maximum. Acceleration is not modelled.

Speeds are in inches per second, like the (inch-normalised) preview segments.
"""
from __future__ import annotations

import math
import re
from functools import lru_cache
from pathlib import Path

import folders
from ini_file import ini_is_mm, ini_value

NGC_DIR = folders.REPO / "linuxcnc/subroutines"

DEFAULT_MAX_IPS = 4.5          # when the INI gives no limit
FALLBACK_FEED_IPM = 10.0       # a feed move with no F anywhere before it (LinuxCNC would refuse)

_CALL_RE = re.compile(r"^\s*o\s*<\s*([a-z0-9_]+)\s*>\s*call\b(.*)$", re.I)
_ARG_RE = re.compile(r"\[([^\]]*)\]")
_F_RE = re.compile(r"(?<![a-z_])F\s*([-+]?\d*\.?\d+)", re.I)
PLACE_ONLY = re.compile(r"(?:G0?[0-3](?![\d.]))?[XYZIJ\d. -]+")     # a line that is a move and nothing else: the feed and all else stay
_G_RE = re.compile(r"(?<![a-z_])G\s*(\d+(?:\.\d+)?)", re.I)


@lru_cache(maxsize=64)
def _sub_feed_args(name: str, ngc_dir: str) -> tuple[int, int]:
    """(index of #<f>, index of #<fp>) in the subroutine's call arguments, 1-based; 0 = none."""
    p = Path(ngc_dir) / f"{name}.ngc"
    f = fp = 0
    try:
        text = p.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return 0, 0
    m = re.search(r"^\s*#<f>\s*=\s*#(\d+)\b", text, re.M)
    if m:
        f = int(m.group(1))
    m = re.search(r"^\s*#<fp>\s*=\s*#(\d+)\b", text, re.M)
    if m:
        fp = int(m.group(1))
    return f, fp


def _num(s: str) -> float | None:
    try:
        return float(s.strip())
    except ValueError:
        return None


def line_feeds(gcode: str, ngc_dir: Path | str = NGC_DIR) -> dict[int, tuple[float, float]]:
    """{ngc line: (feed, plunge feed)} in inches per minute, for every line of the program."""
    out: dict[int, tuple[float, float]] = {}
    k = 1.0                      # program units -> inch
    modal_f = 0.0                # inch/min
    in_sub = False
    for n, raw in enumerate(gcode.splitlines(), 1):
        if not in_sub and PLACE_ONLY.fullmatch(raw):
            out[n] = (modal_f, modal_f)
            continue
        line = re.sub(r"\([^)]*\)", "", raw).split(";", 1)[0]
        if re.match(r"^\s*o(?:\d+|<[^>]+>)\s+sub\b", line, re.I):
            in_sub = True
        if in_sub:
            if re.match(r"^\s*o(?:\d+|<[^>]+>)\s+endsub\b", line, re.I):
                in_sub = False
            continue
        for g in _G_RE.findall(line):
            if g in ("20", "20.0"):
                k = 1.0
            elif g in ("21", "21.0"):
                k = 1 / 25.4
        call = _CALL_RE.match(line)
        if call:
            fi, fpi = _sub_feed_args(call.group(1).lower(), str(ngc_dir))
            args = [_num(a) for a in _ARG_RE.findall(call.group(2))]
            f = args[fi - 1] if 0 < fi <= len(args) and args[fi - 1] else None
            fp = args[fpi - 1] if 0 < fpi <= len(args) and args[fpi - 1] else None
            feed = f * k if f and f > 0 else modal_f
            plunge = fp * k if fp and fp > 0 else feed
            out[n] = (feed, plunge)
            if f and f > 0:
                modal_f = feed   # the subroutine leaves its F modal
            continue
        m = _F_RE.search(line)
        if m:
            modal_f = float(m.group(1)) * k
        elif re.search(r"(?<![a-z_])F\s*[#[]", line, re.I):
            modal_f = 0.0
        out[n] = (modal_f, modal_f)
    return out


def max_linear_ips(ini_path: Path | str | None) -> float:
    """[TRAJ] MAX_LINEAR_VELOCITY (machine units/s) in inches per second."""
    if not ini_path or not Path(ini_path).is_file():
        return DEFAULT_MAX_IPS
    try:
        v = float((ini_value(ini_path, "TRAJ", "MAX_LINEAR_VELOCITY") or "0").split()[0])
    except ValueError:
        return DEFAULT_MAX_IPS
    if v <= 0:
        return DEFAULT_MAX_IPS
    return v / 25.4 if ini_is_mm(ini_path) else v


def segment_feed_ipm(s, feeds: dict[int, tuple[float, float]]) -> float:
    """Programmed feed, without the playback fallback or speed override."""
    if s.kind == "rapid":
        return 0.0
    f, fp = feeds.get(int(s.line), (0.0, 0.0))
    plunge = math.hypot(s.x1 - s.x0, s.y1 - s.y0) < 1e-6 and abs(s.z1 - s.z0) > 1e-6
    return getattr(s, "finish_ipm", 0.0) or (fp if plunge else f)


def segment_speed(s, feeds, max_ips: float) -> float:
    if s.kind == "rapid":
        return max_ips
    return min(max_ips, (segment_feed_ipm(s, feeds) or FALLBACK_FEED_IPM) / 60.0)


def segment_speeds(segs, gcode: str, max_ips: float, ngc_dir: Path | str = NGC_DIR) -> list[float]:
    """Speed (inch/s) for each preview segment."""
    feeds = line_feeds(gcode or "", ngc_dir)
    return [segment_speed(s, feeds, max_ips) for s in segs]
