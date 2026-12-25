"""stick_font: letters of single lines, for engraving: capitals, digits, lower case and the signs a shop marks parts with.

Drawn for this console. Every letter is a few strokes of straight lines and circle arcs, so that a program cuts them as they
are, with real arcs. A capital is 8 units high, a small letter 5.4. Used by mill.py (a part's Python, in the page) and by
part_features.py (the assistant's list of features). Nothing but the standard library.
"""
from __future__ import annotations

import math

CAP = 8.0              # units: the height of a capital, which is what `height` means
LINE = 14.0            # from one line of text to the next
SPACE = 3.6            # a space, besides the gaps beside it
WIDE = 0.18            # the widest line that still leaves the letters open and apart from one another, as a share of their height
SIDE, ROUND, SLANT = 1.45, 1.2, 1.05       # room beside an upright, a bow, a slanting or open side

# A stroke is a list of points (x, y) and arcs (centre x, centre y, radius, from, to) in degrees, counterclockwise when the
# second angle is the larger one; what follows one another is joined by straight lines.
_RING = lambda x, y, r: [(x, y, r, 90, 450)]                                                       # noqa: E731
_BOWL = [(2.2, 3.2, 2.2, 0, 180), (2.2, 2.2, 2.2, 180, 360)]             # of a, d, g, q: open to the upright on its right
_LOBE = [(2.2, 2.2, 2.2, 180, 360), (2.2, 3.2, 2.2, 0, 180)]             # of b, p: to the one on its left
_O = [(2.9, 5.1, 2.9, 0, 180), (2.9, 2.9, 2.9, 180, 360), (5.8, 5.1)]
_DOT = lambda x, y: _RING(x, y, 0.25)                                                              # noqa: E731

GLYPHS: dict[str, list[list[tuple]]] = {
    "A": [[(0, 0), (3, 8), (6, 0)], [(1.0125, 2.7), (4.9875, 2.7)]],
    "B": [[(0, 4.3), (2.9, 4.3), (2.9, 2.15, 2.15, 90, -90), (0, 0), (0, 8), (2.7, 8), (2.7, 6.15, 1.85, 90, -90)]],
    "C": [[(2.8, 5.2, 2.8, 38, 180), (2.8, 2.8, 2.8, 180, 322)]],
    "D": [[(0, 0), (0, 8), (2.4, 8), (2.4, 5, 3, 90, 0), (2.4, 3, 3, 0, -90), (0, 0)]],
    "E": [[(4.6, 8), (0, 8), (0, 0), (4.6, 0)], [(0, 4.2), (3.7, 4.2)]],
    "F": [[(4.6, 8), (0, 8), (0, 0)], [(0, 4.2), (3.7, 4.2)]],
    "G": [[(2.8, 5.2, 2.8, 38, 180), (2.8, 2.8, 2.8, 180, 360), (5.6, 3.8), (3.3, 3.8)]],
    "H": [[(0, 0), (0, 8)], [(0, 4.2), (5.2, 4.2)], [(5.2, 8), (5.2, 0)]],
    "I": [[(0, 0), (0, 8)]],
    "J": [[(3.7, 8), (1.85, 1.85, 1.85, 0, -165)]],
    "K": [[(0, 0), (0, 8)], [(4.8, 8), (0, 3.1)], [(1.7, 4.8354167), (5, 0)]],
    "L": [[(0, 8), (0, 0), (4.3, 0)]],
    "M": [[(0, 0), (0, 8), (3.2, 2.4), (6.4, 8), (6.4, 0)]],
    "N": [[(0, 0), (0, 8), (5.2, 0), (5.2, 8)]],
    "O": [_O],
    "P": [[(0, 0), (0, 8), (2.75, 8), (2.75, 5.8, 2.2, 90, -90), (0, 3.6)]],
    "Q": [_O, [(3.7, 1.9), (6, -0.6)]],
    "R": [[(0, 0), (0, 8), (2.75, 8), (2.75, 5.85, 2.15, 90, -90), (0, 3.7)], [(2.6, 3.7), (5, 0)]],
    "S": [[(2.8, 6, 2, 35, 90), (2.1, 5.95, 2.05, 90, 270), (2.8, 1.95, 1.95, 90, -90), (2, 2, 2, -90, -145)]],
    "T": [[(0, 8), (5.6, 8)], [(2.8, 8), (2.8, 0)]],
    "U": [[(0, 8), (2.6, 2.6, 2.6, 180, 360), (5.2, 8)]],
    "V": [[(0, 8), (2.8, 0), (5.6, 8)]],
    "W": [[(0, 8), (2, 0), (4, 6.4), (6, 0), (8, 8)]],
    "X": [[(0, 0), (5.2, 8)], [(0, 8), (5.2, 0)]],
    "Y": [[(0, 8), (2.7, 3.8), (5.4, 8)], [(2.7, 3.8), (2.7, 0)]],
    "Z": [[(0, 8), (5, 8), (0, 0), (5, 0)]],
    "a": [[(4.4, 5.4), (4.4, 0)], _BOWL],
    "b": [[(0, 8), (0, 0)], _LOBE],
    "c": [[(2.2, 3.2, 2.2, 42, 180), (2.2, 2.2, 2.2, 180, 318)]],
    "d": [[(4.4, 8), (4.4, 0)], _BOWL],
    "e": [[(0, 2.8), (4.4, 2.8), (2.2, 3.2, 2.2, 0, 180), (2.2, 2.2, 2.2, 180, 312)]],
    "f": [[(2.9, 6.3, 1.7, 75, 180), (1.2, 0)], [(0, 5.4), (2.9, 5.4)]],
    "g": [[(4.4, 5.4), (2.3, -0.4, 2.1, 0, -145)], _BOWL],
    "h": [[(0, 8), (0, 0)], [(2.1, 3.3, 2.1, 180, 0), (4.2, 0)]],
    "i": [[(0, 5.4), (0, 0)], _DOT(0, 7.5)],
    "j": [[(1.5, 5.4), (0, -1, 1.5, 0, -100)], _DOT(1.5, 7.5)],
    "k": [[(0, 8), (0, 0)], [(3.8, 5.4), (0, 1.9)], [(1.52, 3.3), (4, 0)]],
    "l": [[(0, 8), (1.3, 1.3, 1.3, 180, 285)]],
    "m": [[(0, 5.4), (0, 0)], [(1.65, 3.75, 1.65, 180, 0), (3.3, 0)], [(4.95, 3.75, 1.65, 180, 0), (6.6, 0)]],
    "n": [[(0, 5.4), (0, 0)], [(2.1, 3.3, 2.1, 180, 0), (4.2, 0)]],
    "o": [[(2.3, 3.1, 2.3, 0, 180), (2.3, 2.3, 2.3, 180, 360), (4.6, 3.1)]],
    "p": [[(0, 5.4), (0, -2.4)], _LOBE],
    "q": [[(4.4, 5.4), (4.4, -2.4)], _BOWL],
    "r": [[(0, 5.4), (0, 0)], [(2.1, 3.3, 2.1, 180, 62)]],
    "s": [[(2.4, 4.05, 1.35, 35, 90), (1.35, 4.05, 1.35, 90, 270), (2.4, 1.35, 1.35, 90, -90), (1.35, 1.35, 1.35, -90, -145)]],
    "t": [[(1.2, 7.4), (2.6, 1.4, 1.4, 180, 280)], [(0, 5.4), (2.9, 5.4)]],
    "u": [[(0, 5.4), (2.1, 2.1, 2.1, 180, 360)], [(4.2, 5.4), (4.2, 0)]],
    "v": [[(0, 5.4), (2.1, 0), (4.2, 5.4)]],
    "w": [[(0, 5.4), (1.6, 0), (3.2, 4.4), (4.8, 0), (6.4, 5.4)]],
    "x": [[(0, 0), (4, 5.4)], [(0, 5.4), (4, 0)]],
    "y": [[(0, 5.4), (2.2, 0)], [(4.4, 5.4), (1.2222, -2.4)]],
    "z": [[(0, 5.4), (3.9, 5.4), (0, 0), (3.9, 0)]],
    "0": [[(2.4, 5.6, 2.4, 0, 180), (2.4, 2.4, 2.4, 180, 360), (4.8, 5.6)]],
    "1": [[(0, 6.2), (1.9, 8), (1.9, 0)]],
    "2": [[(2.35, 5.65, 2.35, 168, -45.17), (0, 0), (4.7, 0)]],
    "3": [[(2.25, 6.1, 1.9, 155, -90), (2.2, 2.1, 2.1, 90, -152)]],
    "4": [[(3.6, 0), (3.6, 8), (0, 2.4), (5, 2.4)]],
    "5": [[(4.3, 8), (0.6, 8), (2.2, 2.6, 2.6, 139, -145)]],
    "6": [[(5.92, 2.4, 5.92, 108.93, 180), (2.4, 2.4, 2.4, 180, 540)]],
    "7": [[(0, 8), (4.6, 8), (1.4, 0)]],
    "8": [[(2.3, 6.1, 1.9, -90, 270), (2.3, 2.1, 2.1, 90, -270)]],
    "9": [[(-1.12, 5.6, 5.92, -71.07, 0), (2.4, 5.6, 2.4, 0, 360)]],
    ".": [_DOT(0, 0.25)],
    ",": [[(0.8, 0.6), (0, -1.4)]],
    ":": [_DOT(0, 0.25), _DOT(0, 4.9)],
    ";": [[(0.8, 0.6), (0, -1.4)], _DOT(0.8, 4.9)],
    "-": [[(0, 3.6), (3.2, 3.6)]],
    "+": [[(0, 3.8), (4.4, 3.8)], [(2.2, 6), (2.2, 1.6)]],
    "±": [[(0, 4.6), (4.4, 4.6)], [(2.2, 6.8), (2.2, 2.4)], [(4.4, 0.6), (0, 0.6)]],
    "=": [[(0, 5), (4.4, 5)], [(4.4, 2.6), (0, 2.6)]],
    "×": [[(0, 1.8), (4, 5.8)], [(0, 5.8), (4, 1.8)]],
    "/": [[(0, 0), (3.8, 8)]],
    "#": [[(1.2, 0.3), (2.4, 7.7)], [(4.6, 7.7), (3.4, 0.3)], [(0, 2.6), (5.2, 2.6)], [(5.8, 5.4), (0.6, 5.4)]],
    "(": [[(7.76, 3.7, 7.76, 137.93, 222.07)]],
    ")": [[(-5.76, 3.7, 7.76, 42.07, -42.07)]],
    "'": [[(0, 8), (0, 6)]],
    '"': [[(0, 8), (0, 6)], [(1.8, 6), (1.8, 8)]],
    "&": [[(5.3, 0), (2.4, 6.35, 1.65, 218.2, -65.7), (2.1, 2.1, 2.1, 114.3, 325), (5.2, 2.866)]],
    "%": [_RING(1.4, 6.6, 1.4), [(6.1, 8), (0.9, 0)], _RING(5.6, 1.4, 1.4)],
    "⌀": [_RING(3, 4, 2.7), [(0.4, 0), (5.6, 8)]],
    "°": [_RING(1.2, 6.8, 1.2)],
    "_": [[(0, -1), (4.6, -1)]],
    "!": [[(0, 8), (0, 2.4)], _DOT(0, 0.25)],
    "?": [[(2.1, 6, 2, 165, -45), (2.1, 3.2), (2.1, 2.4)], _DOT(2.1, 0.25)],
    "<": [[(4, 6.4), (0, 3.8), (4, 1.2)]],
    ">": [[(0, 6.4), (4, 3.8), (0, 1.2)]],
}
_LEFT = {**dict.fromkeys("CDGOQcdegoq0689&%⌀°(", ROUND), **dict.fromkeys("AJSTVWXYZastvwxyzf123457.,:;-+±=×/#<>?)j", SLANT), "D": SIDE}
_RIGHT = {**dict.fromkeys("BDOPQSbeops035689%⌀°)", ROUND), **dict.fromkeys("ACEFGKLRTVWXYZackrtvwxyzf2467.,:;-+±=×/#<>?(l&", SLANT), "a": SIDE, "G": ROUND}
_SAME = {"Ø": "⌀", "ø": "⌀", "∅": "⌀", "–": "-", "—": "-", "−": "-", "‐": "-", "‑": "-", "’": "'", "‘": "'", "′": "'", "“": '"', "”": '"', "″": '"', "º": "°", "\u00a0": " ", "\t": " "}


def _known(text: str) -> str:
    text = "".join(_SAME.get(c, c) for c in str(text).replace("\r", ""))
    odd = [c for c in dict.fromkeys(text) if c not in GLYPHS and c not in " \n"]
    if odd:
        signs = " ".join(c for c in GLYPHS if not c.isalnum())
        raise ValueError(f"there is no single-line letter for {' '.join(odd)}: there are A to Z, a to z, 0 to 9 and {signs}")
    if not text.strip():
        raise ValueError("there is no text to engrave")
    return text


def _points(stroke: list[tuple], x0: float = 0.0, y0: float = 0.0, k: float = 1.0) -> list[list[float]]:
    """A stroke as [[x, y], [x, y] or [x, y, centre x, centre y, 1 (counterclockwise) or -1], ...], no arc over half a turn."""
    out: list[list[float]] = []
    for q in stroke:
        if len(q) == 2:
            p = [x0 + k * q[0], y0 + k * q[1]]
            if not out or math.dist(p, out[-1][:2]) > 1e-9:
                out.append(p)
            continue
        cx, cy, r, a, b = q
        spot = lambda t, cx=cx, cy=cy, r=r: [x0 + k * (cx + r * math.cos(math.radians(t))), y0 + k * (cy + r * math.sin(math.radians(t)))]      # noqa: E731
        if not out or math.dist(spot(a), out[-1][:2]) > 1e-3 * k * r:
            out.append(spot(a))
        n = max(1, math.ceil(abs(b - a) / 180 - 1e-9))
        out += [[*spot(a + (b - a) * (i + 1) / n), x0 + k * cx, y0 + k * cy, 1 if b > a else -1] for i in range(n)]
    return out


def box_of(strokes: list) -> tuple[float, float, float, float]:
    """(x0, y0, x1, y1) of strokes as _points() gives them, arcs with all they reach."""
    xs, ys = [], []
    for s in strokes:
        for x, y in outline(s):
            xs.append(x)
            ys.append(y)
    return min(xs), min(ys), max(xs), max(ys)


def outline(stroke: list, step: float = 5.0, long: float = 0.0) -> list[tuple[float, float]]:
    """A stroke as points on it, its arcs in steps of so many degrees (and their outermost points), and no step longer than long."""
    out = [tuple(stroke[0][:2])]
    for p in stroke[1:]:
        x, y = out[-1]
        if len(p) == 5:
            cx, cy, way = p[2:]
            r, a = math.hypot(x - cx, y - cy), math.degrees(math.atan2(y - cy, x - cx))
            w = (math.degrees(math.atan2(p[1] - cy, p[0] - cx)) - a) * way % 360 or 360.0
            stops = [w * i / max(1, math.ceil(w / step)) for i in range(1, max(1, math.ceil(w / step)))]
            stops += [t for t in ((q - a) * way % 360 for q in (0, 90, 180, 270)) if 1e-6 < t < w - 1e-6]
            out += [(cx + r * math.cos(math.radians(a + way * t)), cy + r * math.sin(math.radians(a + way * t))) for t in sorted(stops)]
        out.append(tuple(p[:2]))
    if long:
        fine = out[:1]
        for (x, y), (u, v) in zip(out, out[1:]):
            n = min(1000, max(1, math.ceil(math.dist((x, y), (u, v)) / long)))
            fine += [(x + (u - x) * i / n, y + (v - y) * i / n) for i in range(1, n + 1)]
        return fine
    return out


def apart(strokes: list, most: float) -> float:
    """The least distance between two strokes that don't touch, up to `most`."""
    pieces = []
    for i, s in enumerate(strokes):
        pts = outline(s, 15)
        pieces += [(min(a[0], b[0]), i, a, b) for a, b in zip(pts, pts[1:])]
    pieces.sort(key=lambda q: q[0])
    near: dict[tuple[int, int], float] = {}
    for n, (_x, i, a, b) in enumerate(pieces):
        end = max(a[0], b[0]) + most
        for x, j, c, d in pieces[n + 1:]:
            if x > end:
                break
            if i == j or min(c[1], d[1]) > max(a[1], b[1]) + most or max(c[1], d[1]) < min(a[1], b[1]) - most:
                continue
            key = (min(i, j), max(i, j))
            near[key] = min(near.get(key, most), _between(a, b, c, d))
    return min([v for v in near.values() if v > 1e-6], default=most)


def _between(a: tuple, b: tuple, c: tuple, d: tuple) -> float:
    """how far two straight pieces are from one another"""
    def to(p: tuple, a: tuple, b: tuple) -> float:
        x, y = b[0] - a[0], b[1] - a[1]
        t = max(0.0, min(1.0, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y or 1.0)))
        return math.hypot(p[0] - a[0] - t * x, p[1] - a[1] - t * y)

    def side(a: tuple, b: tuple, p: tuple) -> float:
        return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
    if side(a, b, c) * side(a, b, d) < 0 and side(c, d, a) * side(c, d, b) < 0:
        return 0.0
    return min(to(a, c, d), to(b, c, d), to(c, a, b), to(d, a, b))


def strokes_of(text: str, height: float, align: str = "center") -> list[list[list[float]]]:
    """The strokes of a text whose capitals are this high, as _points() has them, letter by letter. X0 Y0 is its middle, or with
    align "left" or "right" the middle of its left or right end; more than one line stand under one another."""
    if align not in ("left", "center", "right"):
        raise ValueError('align is "left", "center" or "right"')
    k = height / CAP
    lines = _known(text).split("\n")
    out = []
    for n, line in enumerate(lines):
        x, last, row = 0.0, None, []
        for c in line.strip(" "):
            if c == " ":
                x += SPACE
                continue
            shape = [_points(s) for s in GLYPHS[c]]
            x0, _y0, x1, _y1 = box_of(shape)
            if last is not None:
                x += _RIGHT.get(last, SIDE) + _LEFT.get(c, SIDE)
            row += [_points(s, x - x0) for s in GLYPHS[c]]
            x += x1 - x0
            last = c
        off = {"left": 0.0, "center": -x / 2, "right": -x}[align]
        down = (len(lines) - 1) * LINE / 2 - n * LINE - CAP / 2
        out += [_turned(s, k, off * k, down * k) for s in row]
    return out


def _turned(stroke: list, k: float = 1.0, dx: float = 0.0, dy: float = 0.0, angle: float = 0.0) -> list:
    """the stroke made k times as big, turned about X0 Y0 and moved"""
    c, s = math.cos(math.radians(angle)) * k, math.sin(math.radians(angle)) * k
    put = lambda x, y: [dx + c * x - s * y, dy + s * x + c * y]                                    # noqa: E731
    return [[*put(p[0], p[1]), *([*put(p[2], p[3]), p[4]] if len(p) == 5 else [])] for p in stroke]


def placed(strokes: list, at: tuple = (0.0, 0.0), angle: float = 0.0) -> list:
    return [_turned(s, 1.0, at[0], at[1], angle) for s in strokes]


def drawn(lines, k: float = 1.0) -> list:
    """strokes somebody gives: lists of points (x, y) and arcs (centre x, centre y, radius, from, to), as the letters above"""
    out = []
    for line in lines:
        items = [tuple(float(v) for v in p) for p in line]
        if not items or any(len(p) not in (2, 5) or not all(math.isfinite(v) for v in p) for p in items):
            raise ValueError("a line is a list of points (x, y), or arcs (centre x, centre y, radius, from, to) in degrees")
        if any(len(p) == 5 and (p[2] <= 0 or not 0 < abs(p[4] - p[3]) <= 360) for p in items):
            raise ValueError("an arc is (centre x, centre y, radius, from, to): a radius over 0, and up to 360 degrees round")
        s = _points(items, 0.0, 0.0, k)
        if len(s) < 2:
            raise ValueError("a line needs two points or more")
        out.append(s)
    if not out:
        raise ValueError("there are no lines to engrave")
    return out
