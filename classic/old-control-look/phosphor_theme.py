"""Phosphor colour theme for the ConvoMill console.

The original ConvoMill has a green P31 CRT. The unified console keeps that look across the whole
window: every neutral or blue UI colour is mapped onto a single phosphor ramp by luminance, while
saturated alert colours (red, orange, amber, yellow) are kept so E-STOP, faults and holds still
stand out.

Two entry points:
  * ``phosphorize_css(css)`` rewrites ``#rrggbb`` and ``rgb()/rgba()`` colours in a CSS string.
  * ``PhosphorCairo(cr)`` wraps a Cairo context so ``set_source_rgb[a]`` go through the same map
    (used by the Cairo toolpath preview so it matches the CRT).

``enable()`` turns the theme on for modules that call ``themed_css()`` before loading CSS; it is
off by default, so the older consoles keep their own colours.
"""
from __future__ import annotations

import colorsys
import re
from typing import Any

# Bright end of each ramp (what full-luminance white becomes) and how much red/blue mixes in.
_RAMPS: dict[str, tuple[float, float, float]] = {
    "green": (0.20, 1.00, 0.42),
    "amber": (1.00, 0.70, 0.18),
}

_enabled = False
_mode = "green"


def enable(mode: str = "green") -> None:
    global _enabled, _mode
    _enabled = True
    _mode = mode if mode in _RAMPS else "green"


def disable() -> None:
    global _enabled
    _enabled = False


def is_enabled() -> bool:
    return _enabled


def mode() -> str:
    return _mode


def _is_alert(r: float, g: float, b: float) -> bool:
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    hue = h * 360.0
    return s > 0.45 and 0.12 < l < 0.97 and (hue < 66.0 or hue > 330.0)


def map_rgb(r: float, g: float, b: float, ramp: str | None = None) -> tuple[float, float, float]:
    """Map one colour (0..1 floats) onto the phosphor ramp; alert hues pass through."""
    if _is_alert(r, g, b):
        return (r, g, b)
    y = max(0.0, min(1.0, 0.2126 * r + 0.7152 * g + 0.0722 * b))
    pr, pg, pb = _RAMPS.get(ramp or _mode, _RAMPS["green"])
    peak = min(1.0, y * 1.12)
    y3 = y * y * y
    if pg >= pr:  # green ramp: green carries the level, red/blue rise toward white at the top
        return (peak * (0.12 + 0.60 * y3), peak, peak * (0.30 + 0.45 * y3))
    # amber ramp: red carries the level
    return (peak, peak * (0.62 + 0.30 * y3), peak * (0.10 + 0.55 * y3))


def _hex(c: tuple[float, float, float]) -> str:
    return "#%02x%02x%02x" % tuple(max(0, min(255, int(round(v * 255)))) for v in c)


_HEX_RE = re.compile(r"#([0-9a-fA-F]{6})\b")
_RGBA_RE = re.compile(r"rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(,\s*[0-9.]+\s*)?\)")


def phosphorize_css(css: str, ramp: str | None = None) -> str:
    def _hex_sub(m: re.Match) -> str:
        v = m.group(1)
        rgb = tuple(int(v[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
        return _hex(map_rgb(*rgb, ramp=ramp))

    def _rgba_sub(m: re.Match) -> str:
        rgb = tuple(int(m.group(i)) / 255.0 for i in (1, 2, 3))
        r, g, b = (int(round(v * 255)) for v in map_rgb(*rgb, ramp=ramp))
        alpha = m.group(4)
        return f"rgba({r}, {g}, {b}{alpha})" if alpha else f"rgb({r}, {g}, {b})"

    return _RGBA_RE.sub(_rgba_sub, _HEX_RE.sub(_hex_sub, css))


def themed_css(css: Any) -> Any:
    """Return ``css`` (str or bytes) phosphorized when the theme is enabled, else unchanged."""
    if not _enabled:
        return css
    if isinstance(css, (bytes, bytearray)):
        return phosphorize_css(bytes(css).decode("utf-8")).encode("utf-8")
    return phosphorize_css(css)


class PhosphorCairo:
    """Cairo context proxy that maps source colours onto the phosphor ramp."""

    __slots__ = ("_cr", "_ramp")

    def __init__(self, cr: Any, ramp: str | None = None):
        object.__setattr__(self, "_cr", cr)
        object.__setattr__(self, "_ramp", ramp)

    def __getattr__(self, name: str) -> Any:
        return getattr(self._cr, name)

    def set_source_rgb(self, r: float, g: float, b: float) -> None:
        self._cr.set_source_rgb(*map_rgb(r, g, b, self._ramp))

    def set_source_rgba(self, r: float, g: float, b: float, a: float = 1.0) -> None:
        self._cr.set_source_rgba(*map_rgb(r, g, b, self._ramp), a)
