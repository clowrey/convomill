"""sign_text: texts in letters that have an outline, for mill.py's carve_text() and text_pocket(): where each letter stands, and its
closed lines as straight pieces and arcs. The letters come from sign_fonts.js, which the page reads too, or from what a part's Python
holds of somebody's own font (own_font() in mill.py). As sign_text.js lays them out. Nothing but the standard library, unless letters
run into one another."""
from __future__ import annotations

import json
import math
import re
import unicodedata
from pathlib import Path

LINE = 1.6             # from one line of a text to the next, in capitals' heights
MOST = 200             # letters in one text
_known: dict = {}
_HIDDEN = re.compile("[\0-\x09\x0b-\x1f\x7f\u200b-\u200f\u2060\ufeff]")
_OTHER = re.compile("[\u0590-\u08ff\u0900-\u0dff\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u200f\ufb1d-\ufdff\ufe70-\ufefe]")          # writing from the right to the left, or whose letters change with those beside them
_PIECES = re.compile(r"([mlqtz])([^mlqtz]*)")
_NUMBER = re.compile(r"-?\d+(?:\.\d+)?")


def fonts() -> dict:
    """the fonts that come with the console: {name: {"cap", "letters", "kern"}}"""
    if not _known:
        here = Path(__file__).resolve()
        beside, near = here.with_name("sign_fonts.js"), here.parent.parent / "letters" / "sign_fonts.js"          # (in the browser's Python it lies beside this file)
        text = (beside if beside.is_file() else near).read_text(encoding="utf-8")
        _known.update(json.loads(text[text.index("export const FONTS = ") + 21:text.rindex("}") + 1]))
    return _known


def font_of(font) -> dict:
    if isinstance(font, dict):
        return checked(font)
    if font not in fonts():
        raise ValueError(f'There is no font "{font}" here: there are {", ".join(fonts())}, and own_font() for another one')
    return fonts()[font]


def checked(font: dict) -> dict:
    ok = isinstance(font.get("letters"), dict) and isinstance(font.get("kern", {}), dict) and isinstance(font.get("cap"), (int, float)) and font["cap"] > 0
    if not ok or any(len(v) != 2 or not isinstance(v[1], str) for v in font["letters"].values()):
        raise ValueError("own_font() takes what the page wrote of a font: its cap, letters and kern")
    return font


def plain(text) -> str:
    """as it is laid out: letters with their accents as one sign, no signs that can't be seen"""
    t = _HIDDEN.sub("", re.sub("[\t\u00a0]", " ", re.sub("\r\n?", "\n", unicodedata.normalize("NFC", str(text)))))
    return "\n".join(q.strip() for q in t.split("\n")).strip("\n")


def _letter(font: dict, sign: str):
    it = font["letters"].get(sign)
    if it and it[1][:1] == "=":
        return [it[0], _letter(font, it[1][1])[1] + it[1][2:]]
    return it


def _base(sign: str) -> str:
    return unicodedata.normalize("NFD", sign)[0]


def lines_of(path: str) -> list:
    """an outline as closed lines: [[(x, y), (x, y) a straight one, (control x, control y, x, y), ...], ...]"""
    out, at, now, c = [], (0.0, 0.0), None, None
    for cmd, rest in _PIECES.findall(path):
        v = [float(q) for q in _NUMBER.findall(rest)]
        p = lambda i: (round(at[0] + v[i], 1), round(at[1] + v[i + 1], 1))                              # noqa: E731, B023
        if cmd == "z":
            at, now, c = now[0] if now else at, None, None
        elif cmd == "m":
            at, c = p(0), None
            now = [at]
            out.append(now)
        elif now is None:
            raise ValueError("An outline in own_font() is damaged")
        elif cmd == "l":
            at, c = p(0), None
            now.append(at)
        else:
            c, end = (p(0), p(2)) if cmd == "q" else ((2 * at[0] - c[0], 2 * at[1] - c[1]) if c else at, p(0))
            now.append((*c, *end))
            at = end
    return out


def placed(text, font: dict, align: str = "center") -> list:
    """[(sign, x, y)] in the font's units, from the text's middle, or with align "left" or "right" from the middle of that end"""
    if align not in ("left", "center", "right"):
        raise ValueError('align is "left", "center" or "right"')
    text = plain(text)
    if _OTHER.search(text):
        raise ValueError("This writing can't be laid out here: draw it in a drawing program, as paths")
    missing = [text[max(0, i - 1):i + 1] if unicodedata.combining(c) else c for i, c in enumerate(text) if c != "\n" and c not in font["letters"]]
    if missing:
        raise ValueError(f"The font has no letter for {' '.join(list(dict.fromkeys(missing))[:8])}")
    if not text.strip():
        raise ValueError("There is no text to cut")
    if len(text) > MOST:
        raise ValueError(f"A text of {len(text)} letters is too long: {MOST} at most")
    lines, kern, cap, out = text.split("\n"), font.get("kern", {}), font["cap"], []
    for n, line in enumerate(lines):
        x, last, row, seen = 0.0, "", [], []
        for c in line:
            wide, path = _letter(font, c)
            if last:
                x += kern.get(last + c, kern.get(_base(last) + _base(c), 0))
            xs = [x + v for s in lines_of(path) for p in s for v in p[::2]]
            if xs:
                row.append((c, x))
                seen += (min(xs), max(xs))
            x += wide
            last = c
        if row:
            off = {"left": -min(seen), "center": -(min(seen) + max(seen)) / 2, "right": -max(seen)}[align]
            out += [(c, q + off, ((len(lines) - 1) / 2 - n) * LINE * cap - cap / 2) for c, q in row]
    return out


# ------------------------------------------------------------------ outlines as straight pieces and arcs
def _curve(a, c, b):
    """a curve with one control point: t -> x, y and the way there"""
    def at(t):
        x, y = ((1 - t) ** 2 * a[i] + 2 * t * (1 - t) * c[i] + t * t * b[i] for i in (0, 1))
        u, v = ((1 - t) * (c[i] - a[i]) + t * (b[i] - c[i]) for i in (0, 1))
        if math.hypot(u, v) < 1e-9:
            u, v = b[0] - a[0], b[1] - a[1]
        n = math.hypot(u, v) or 1.0
        return x, y, u / n, v / n
    return at


def _stroke(line: list, k: float, tol: float, fit) -> list:
    """a closed line k times as big: [[x, y], [x, y] or [x, y, centre x, centre y, 1 or -1], ...], as mill.py has them"""
    pts = [[v * k for v in p] for p in line]
    out, last = [pts[0][:]], pts[0]
    for p in pts[1:]:
        end = p[-2:]
        if len(p) == 2:
            if math.dist(last, end) > 1e-9:
                out.append(end[:])
        elif math.dist(last, end) > 1e-9 or math.dist(last, p[:2]) > 1e-9:
            fit(_curve(last, p[:2], end), 0.0, 1.0, tol, out)
        last = end
    if math.dist(out[-1][:2], out[0]) > 1e-9:
        out.append(out[0][:])
    else:
        out[-1][:2] = out[0]
    return out


def _ring(stroke: list) -> list:
    """points on a stroke, its arcs in steps"""
    out = [tuple(stroke[0])]
    for p in stroke[1:]:
        x, y = out[-1]
        if len(p) == 5:
            r, a = math.hypot(x - p[2], y - p[3]), math.atan2(y - p[3], x - p[2])
            w = (math.atan2(p[1] - p[3], p[0] - p[2]) - a) * p[4] % (2 * math.pi)
            n = max(1, math.ceil(w / 0.25))
            out += [(p[2] + r * math.cos(a + p[4] * w * i / n), p[3] + r * math.sin(a + p[4] * w * i / n)) for i in range(1, n)]
        out.append(tuple(p[:2]))
    return out[:-1]


def _area(ring: list) -> float:
    return sum(a[0] * b[1] - a[1] * b[0] for a, b in zip(ring, ring[1:] + ring[:1])) / 2


def _in(ring: list, x: float, y: float) -> bool:
    hit = False
    for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            hit = not hit
    return hit


def _crossed(a: list, b: list) -> bool:
    """two rings, which may only touch as well, or one with itself"""
    side = lambda p, q, r: (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])                # noqa: E731
    ea, eb = (sorted((min(p[0], q[0]), max(p[0], q[0]), i, p, q) for i, (p, q) in enumerate(zip(r, r[1:] + r[:1]))) for r in (a, b))
    n, own, hair = len(a), a is b, 1e-9 * (abs(a[0][0]) + abs(a[0][1]) + 1)
    for lo, hi, i, p, q in ea:
        for lo2, hi2, j, r, s in eb:
            if lo2 > hi + hair:
                break
            if hi2 < lo or min(r[1], s[1]) > max(p[1], q[1]) or max(r[1], s[1]) < min(p[1], q[1]) or (own and (abs(i - j) < 2 or abs(i - j) == n - 1)):
                continue
            u, v = side(p, q, r) * side(p, q, s), side(r, s, p) * side(r, s, q)
            if (u < 0 and v < 0) or (not own and u <= 0 and v <= 0):
                return True
    return False


def _box(ring: list) -> tuple:
    return min(p[0] for p in ring), min(p[1] for p in ring), max(p[0] for p in ring), max(p[1] for p in ring)


def _touch(a: tuple, b: tuple) -> bool:
    return a[0] <= b[2] and b[0] <= a[2] and a[1] <= b[3] and b[1] <= a[3]


# ------------------------------------------------------------------ outlines that cross themselves
def _met(e, f, hair: float) -> list:
    """the points that two pieces of outlines have in common, also where one ends on the other. A piece: (from, to, None) or (from, to, middle, radius, way)"""
    (a, b, *_), (c, d, *_), out = e, f, []
    if not e[2] and not f[2]:
        u, v, w = (b[0] - a[0], b[1] - a[1]), (d[0] - c[0], d[1] - c[1]), (c[0] - a[0], c[1] - a[1])
        den = u[0] * v[1] - u[1] * v[0]
        if abs(den) > 1e-9 * math.hypot(*u) * math.hypot(*v):
            t = (w[0] * v[1] - w[1] * v[0]) / den
            out.append((a[0] + t * u[0], a[1] + t * u[1]))
    elif e[2] and f[2]:
        (m, r), (n, s) = e[2:4], f[2:4]
        far = math.dist(m, n)
        if far > hair and abs(r - s) - hair < far < r + s + hair:
            x = (far * far + r * r - s * s) / (2 * far)
            y, u = math.sqrt(max(0.0, r * r - x * x)), ((n[0] - m[0]) / far, (n[1] - m[1]) / far)
            out += [(m[0] + x * u[0] - q * u[1], m[1] + x * u[1] + q * u[0]) for q in (y, -y)]
    else:
        (a, b, *_), (m, r) = (e, f[2:4]) if f[2] else (f, e[2:4])
        long = math.dist(a, b)
        u = ((b[0] - a[0]) / long, (b[1] - a[1]) / long)
        x, y = (m[0] - a[0]) * u[0] + (m[1] - a[1]) * u[1], (m[0] - a[0]) * u[1] - (m[1] - a[1]) * u[0]
        if abs(y) < r + hair:
            q = math.sqrt(max(0.0, r * r - y * y))
            out += [(a[0] + p * u[0], a[1] + p * u[1]) for p in (x - q, x + q)]
    return [p for p in [*out, *e[:2], *f[:2]] if _along(e, p, hair) is not None and _along(f, p, hair) is not None]


def _along(e, p, hair: float):
    """where a point is on a piece, 0 to 1; None: it is not on it"""
    a, b = e[:2]
    if math.dist(p, a) < hair:
        return 0.0
    if math.dist(p, b) < hair:
        return 1.0
    if not e[2]:
        long = math.dist(a, b)
        t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / long ** 2
        return t if 0 < t < 1 and abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) < hair * long else None
    m, r, way = e[2:]
    if abs(math.dist(p, m) - r) > hair:
        return None
    turn = lambda q: (math.atan2(q[1] - m[1], q[0] - m[0]) - math.atan2(a[1] - m[1], a[0] - m[0])) * way % (2 * math.pi)                     # noqa: E731
    t = turn(p) / turn(b)
    return t if 0 < t < 1 else None


def _untangled(strokes: list) -> list:
    """Closed lines of which some cross themselves, as in many fonts with a weight to choose, as the lines round what they fill together: all are
    divided where they meet, and the pieces that are filled on one side only are kept, that side to their left. [] when that doesn't work out"""
    import numpy as np
    pts = [p for s in strokes for p in _ring(s)]
    size = max(max(p[i] for p in pts) - min(p[i] for p in pts) for i in (0, 1))
    hair, parts, fine = 1e-7 * size, [], []
    for s in strokes:
        ring = []
        for p, q in zip(s, s[1:]):
            a, b = tuple(p[:2]), tuple(q[:2])
            if math.dist(a, b) < hair:
                continue
            e = (a, b, tuple(q[2:4]), math.dist(a, q[2:4]), q[4]) if len(q) == 5 else (a, b, None)
            parts.append(e)
            n = max(1, math.ceil(_turn(e) / math.sqrt(1.6e-5 * size / e[3]))) if e[2] else 1            # (no further than 2e-6 of it from the arc)
            ring += [_at(e, i / n) for i in range(n)]
        fine.append(np.array([ring, ring[1:] + ring[:1]]))
    ax, ay, bx, by = np.concatenate(fine, 1).transpose(0, 2, 1).reshape(4, -1)

    def filled(x, y) -> bool:                            # more often round one way than the other
        up = (ay <= y) != (by <= y)
        px, py, qx, qy = ax[up], ay[up], bx[up], by[up]
        return int(np.where(px + (y - py) * (qx - px) / (qy - py) > x, np.where(qy > py, 1, -1), 0).sum()) != 0

    boxes = [_box([_at(e, i / 8) for i in range(9)]) for e in parts]
    wide = lambda b, e: (b[0] - 0.02 * _long(e), b[1] - 0.02 * _long(e), b[2] + 0.02 * _long(e), b[3] + 0.02 * _long(e))                  # noqa: E731
    boxes, cuts = [wide(b, e) for b, e in zip(boxes, parts)], [[0.0, 1.0] for _e in parts]
    for i, e in enumerate(parts):
        for j in range(i):
            if _touch(boxes[i], boxes[j]):
                for p in _met(e, parts[j], 10 * hair):
                    cuts[i].append(_along(e, p, 10 * hair))
                    cuts[j].append(_along(parts[j], p, 10 * hair))
    keep, seen = [], set()
    for e, all_cuts in zip(parts, cuts):
        at = sorted(set(all_cuts))
        at = [t for i, t in enumerate(at) if not i or (t - at[i - 1]) * _long(e) > 20 * hair]
        for t0, t1 in zip(at, [*at[1:-1], 1.0]):
            a, m, b = (_at(e, t) for t in (t0, (t0 + t1) / 2, t1))
            u = ((m[0] - e[2][0]) / e[3] * e[4], (m[1] - e[2][1]) / e[3] * e[4]) if e[2] else ((e[1][1] - e[0][1]) / _long(e), (e[0][0] - e[1][0]) / _long(e))
            off = min(2e-5 * size, 0.05 * (t1 - t0) * _long(e))
            right, left = (filled(m[0] + w * off * u[0], m[1] + w * off * u[1]) for w in (1, -1))         # (u points to its right)
            key = (round(m[0] / size, 5), round(m[1] / size, 5))
            if left == right or key in seen:
                continue
            seen.add(key)
            keep.append((a, b, e[2], e[4] if e[2] else 0) if left else (b, a, e[2], -e[4] if e[2] else 0))
    out = []
    while keep:
        run = [keep.pop(0)]
        while math.dist(run[-1][1], run[0][0]) > 100 * hair:
            near = [i for i, e in enumerate(keep) if math.dist(e[0], run[-1][1]) < 100 * hair]
            if not near:
                return []
            # (where two shapes touch in a point it goes round the one)
            u = _way(run[-1], 1)
            run.append(keep.pop(max(near, key=lambda i: math.atan2(u[0] * _way(keep[i], 0)[1] - u[1] * _way(keep[i], 0)[0], u[0] * _way(keep[i], 0)[0] + u[1] * _way(keep[i], 0)[1]))))
        stroke = [list(run[0][0])]
        for i, (_a, b, m, way) in enumerate(run):
            end = run[0][0] if i == len(run) - 1 else b
            stroke.append([*end, *m, way] if m else [*end])
        out.append(stroke)
    return out


def _way(run, end: int) -> tuple:
    """the way there at the beginning (0) or the end (1) of (from, to, middle or None, 1 or -1)"""
    a, b, m, way = run
    return (way * (m[1] - run[end][1]), way * (run[end][0] - m[0])) if m else (b[0] - a[0], b[1] - a[1])


def _turn(e) -> float:
    a, b, m, _r, way = e
    return (math.atan2(b[1] - m[1], b[0] - m[0]) - math.atan2(a[1] - m[1], a[0] - m[0])) * way % (2 * math.pi)


def _long(e) -> float:
    return _turn(e) * e[3] if e[2] else math.dist(*e[:2])


def _at(e, t: float) -> tuple:
    a, b = e[:2]
    if t in (0, 1) or not e[2]:
        return a if t == 0 else b if t == 1 else (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
    m, r, way = e[2:]
    w = math.atan2(a[1] - m[1], a[0] - m[0]) + way * _turn(e) * t
    return m[0] + r * math.cos(w), m[1] + r * math.sin(w)


def _shape(sign: str, strokes: list) -> tuple[list, bool]:
    """A letter's closed lines without those that bound nothing, as they lie in one another; and whether some of them cross.
    What a font fills is where they go round more often one way than the other."""
    rings = [_ring(s) for s in strokes]
    if any(len(r) > 2 and _crossed(r, r) for r in rings):
        out = _untangled(strokes)
        if out and not any(_crossed(r, r) for r in map(_ring, out)):
            return out, False
        raise ValueError(f'An outline of the letter {sign} crosses itself, which can\'t be cut: take another font')
    boxes, ways = [_box(r) for r in rings], [1 if _area(r) > 0 else -1 for r in rings]
    if any(_touch(boxes[i], boxes[j]) and _crossed(rings[i], rings[j]) for i in range(len(rings)) for j in range(i)):
        return strokes, True
    out = []
    for i, s in enumerate(strokes):
        around = sum(ways[j] for j in range(len(rings)) if j != i and _touch(boxes[i], boxes[j]) and abs(_area(rings[j])) > abs(_area(rings[i])) and _in(rings[j], *rings[i][0]))
        if (around == 0) != (around + ways[i] == 0):
            out.append(s)
    return out, False


def strokes_of(text, height: float, align: str = "center", font="Sans", tol: float = 0.0002, fit=None) -> list:
    """The closed lines of a text whose capitals are this high, as straight pieces and arcs no further than tol from the letters
    (fit: mill.py's _fit). Letters that run into one another are one shape."""
    font = font_of(font)
    k, shapes, out = height / font["cap"], {}, []
    for c, x, y in placed(text, font, align):
        if c not in shapes:
            shapes[c] = _shape(c, [_stroke(s, k, tol, fit) for s in lines_of(_letter(font, c)[1]) if len(s) > 2])
        strokes, crossed = shapes[c]
        out.append(([_moved(s, x * k, y * k) for s in strokes], crossed))
    rings = [[_ring(s) for s in strokes] for strokes, _c in out]
    boxes = [_box([p for r in q for p in r]) if q else (1e9, 1e9, -1e9, -1e9) for q in rings]
    # (also one that lies in the metal of another: it must not become a hole there)
    within = lambda a, b: any(sum(_in(q, *p[0]) for q in b) % 2 for p in a)                             # noqa: E731
    run = any(c for _s, c in out) or any(_touch(boxes[i], boxes[j]) and (within(rings[i], rings[j]) or within(rings[j], rings[i]) or any(_crossed(p, q) for p in rings[i] for q in rings[j]))
                                         for i in range(len(out)) for j in range(i))
    return _joined([s for s, _c in out], height) if run else [s for strokes, _c in out for s in strokes]


def _moved(stroke: list, dx: float, dy: float) -> list:
    return [[p[0] + dx, p[1] + dy, *([p[2] + dx, p[3] + dy, p[4]] if len(p) == 5 else [])] for p in stroke]


def _joined(letters: list, height: float) -> list:
    """letters whose lines cross as one shape each, by the CAD kernel"""
    import mill
    faces = [f for strokes in letters if strokes for f in _faces(strokes)]
    k = mill._inch()  # noqa: SLF001
    faces, holes = mill._one_of_each(faces, [], k)  # noqa: SLF001
    return [mill._outline(w, k) for f in [*faces, *holes] for w in f.wires()]  # noqa: SLF001


def _wire(stroke: list):
    from build123d import Edge, Wire
    edges, at = [], stroke[0]
    for p in stroke[1:]:
        if len(p) == 5:
            r, a = math.dist(at[:2], p[2:4]), math.atan2(at[1] - p[3], at[0] - p[2])
            w = (math.atan2(p[1] - p[3], p[0] - p[2]) - a) * p[4] % (2 * math.pi)
            edges.append(Edge.make_three_point_arc(at[:2], (p[2] + r * math.cos(a + p[4] * w / 2), p[3] + r * math.sin(a + p[4] * w / 2)), p[:2]))
        else:
            edges.append(Edge.make_line(at[:2], p[:2]))
        at = p
    return Wire(edges)


def _up(face):
    return face if face.normal_at().Z > 0 else -face


def _faces(strokes: list) -> list:
    """a letter's lines, some of which cross, as faces; what goes round the other way is taken out"""
    from build123d import Face, Sketch
    ways = [_area(_ring(s)) for s in strokes]
    sign, solid, holes = 1 if max(ways, key=abs) > 0 else -1, [], []
    for s, a in zip(strokes, ways):
        (solid if a * sign > 0 else holes).append(_up(Face(_wire(s))))
    if len(solid) == 1 and not holes:
        return solid
    out = Sketch() + solid
    for h in holes:
        out -= h
    return list(out.faces())


def faces_of(strokes: list) -> list:
    """closed lines that don't cross as faces, each with the holes that are in it"""
    from build123d import Face
    rings = [_ring(s) for s in strokes]
    boxes, areas = [_box(r) for r in rings], [abs(_area(r)) for r in rings]
    over = [[j for j in range(len(rings)) if areas[j] > areas[i] and _touch(boxes[i], boxes[j]) and _in(rings[j], *rings[i][0])] for i in range(len(rings))]
    holes: dict = {}
    for i, q in enumerate(over):
        if len(q) % 2:
            holes.setdefault(min(q, key=lambda j: areas[j]), []).append(_wire(strokes[i]))
    return [_up(Face(_wire(s), holes.get(i, []))) for i, s in enumerate(strokes) if len(over[i]) % 2 == 0]
