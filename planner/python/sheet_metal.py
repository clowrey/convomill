"""sheet_metal: a part of one thickness, taken apart into its flats and bends, for the drawing a laser shop cuts it from.

look(part) says what the solid is as sheet metal, or why it can't be laid flat. Nothing is guessed: a sheet is planes and
round bends of one thickness, every edge of it cut square through, and its volume has to come out as thickness times
surface. What isn't so (cones, stretched forms, rounded edges, bends that meet, a hole drilled through a bend) is
refused in plain words. How much of the flat a bend takes is not known here: page/sheet-metal/sheet_flat.js lays the flats beside each
other with what the shop says of its bends (its K-factor), so another one needs no Python.

flat_step() is the way back: the flat part as a STEP file, from the outlines that sheet_flat.js made.

The page puts this file into the script it runs (page/sheet-metal/next_sheet.js); it uses nothing but build123d and mill.py.
Lengths are in the script's units. Seen from outside, a face's own x and y go right and up.
"""
from __future__ import annotations

import math

MOST = 0.5                 # inches: what is thicker is no sheet
HEM = math.radians(175)    # folded back on itself from here on


class No(Exception):
    """why it can't be laid flat, in plain words"""


class Other(Exception):
    """it is no sheet at all: nothing to say about it"""


def _dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _unit(a):
    n = math.sqrt(_dot(a, a)) or 1.0
    return (a[0] / n, a[1] / n, a[2] / n)


def _xyz(v):
    return (v.X, v.Y, v.Z)


class _Face:
    """one face of the solid: its kind, and which way it looks at a point of it"""

    def __init__(self, face):
        self.face = face
        self.kind = face.geom_type.name
        self.area = face.area
        self.edges = []
        if self.kind == "PLANE":
            self.p, self.n = _xyz(face.center()), _unit(_xyz(face.normal_at()))
        elif self.kind == "CYLINDER":
            ax = face.axis_of_rotation
            self.p, self.d, self.r = _xyz(ax.position), _unit(_xyz(ax.direction)), face.radius
            m = face.position_at(0.5, 0.5)
            self.out = 1 if _dot(_xyz(face.normal_at(m)), self.radial(_xyz(m))) > 0 else -1          # -1: it is the inside of something round

    def radial(self, q):
        v = _sub(q, self.p)
        t = _dot(v, self.d)
        return _unit(tuple(a - t * b for a, b in zip(v, self.d)))

    def normal(self, q):
        if self.kind == "PLANE":
            return self.n
        if self.kind == "CYLINDER":
            return tuple(self.out * c for c in self.radial(q))
        from build123d import Vector
        return _unit(_xyz(self.face.normal_at(Vector(*q))))


class _Edge:
    def __init__(self, edge):
        self.edge, self.of = edge, []
        self.kind = edge.geom_type.name

    def at(self, t):
        return _xyz(self.edge.position_at(t))

    def middle(self):
        return [self.at(t) for t in (0.5, 0.17, 0.83)]


def _faces(part):
    """the faces, and the edges with the faces on both sides of each"""
    faces, edges = [], {}
    for i, f in enumerate(part.faces()):
        one = _Face(f)
        faces.append(one)
        for e in f.edges():
            if e not in edges:
                edges[e] = _Edge(e)
            if i not in edges[e].of:
                edges[e].of.append(i)
                one.edges.append(edges[e])
    return faces, list(edges.values())


def _thickness(faces, k):
    flats = [f for f in faces if f.kind == "PLANE"]
    if not flats:
        raise Other("no flat face")
    base = max(flats, key=lambda f: f.area)
    under = []
    for f in flats:
        gap = _dot(_sub(base.p, f.p), base.n)
        if gap > 1e-3 * k and _dot(base.n, f.n) < -1 + 1e-9 and f.area > 0.05 * base.area:
            under.append((gap, f))
    if not under:
        raise Other("no face opposite")
    gap = min(g for g, _f in under)
    same = [f for g, f in under if g < gap + 1e-4 * k]
    return base, max(same, key=lambda f: f.area), gap


ROUNDED = "Its edges are rounded or chamfered. A laser cuts them square: leave those out of the drawing, and break the edges afterwards"
FORMED = "It has a shape that is pressed or stretched, or a cone. Only flat faces and straight round bends can be laid flat"


def _skin(faces, start, k):
    """all faces of one side of the sheet, from one of them over its smooth edges: [face number]"""
    seen, todo = {start}, [start]
    while todo:
        i = todo.pop()
        for e in faces[i].edges:
            for j in e.of:
                if j in seen or not all(_dot(faces[i].normal(q), faces[j].normal(q)) > 0.99985 for q in e.middle()):
                    continue
                if faces[j].kind not in ("PLANE", "CYLINDER"):
                    raise No(ROUNDED if faces[j].area < 0.1 * faces[start].area else FORMED)
                seen.add(j)
                todo.append(j)
    return sorted(seen)


def _patches(faces, skin):
    """faces of one side that go on in the same plane, or round the same axis, as one: [[face number]]"""
    left, out = set(skin), []
    for i in skin:
        if i not in left:
            continue
        left.discard(i)
        mine, todo = [i], [i]
        while todo:
            a = faces[todo.pop()]
            for e in a.edges:
                for j in e.of:
                    b = faces[j]
                    if j not in left or b.kind != a.kind or not all(_dot(a.normal(q), b.normal(q)) > 0.99985 for q in e.middle()):
                        continue
                    if a.kind == "CYLINDER" and not _coaxial(a, b, 0.0):
                        raise No("Two bends meet with no flat between them: that can't be bent from one sheet as it is drawn")
                    left.discard(j)
                    mine.append(j)
                    todo.append(j)
        out.append(sorted(mine))
    return out


def _coaxial(a, b, more):
    """b is round the same axis as a, its radius bigger by this much"""
    if abs(abs(_dot(a.d, b.d)) - 1) > 1e-6 or abs(b.r - a.r - more) > 5e-4 * max(1.0, a.r):
        return False
    v = _sub(b.p, a.p)
    t = _dot(v, a.d)
    return math.sqrt(max(0.0, _dot(v, v) - t * t)) < 5e-4 * max(1.0, a.r)


def _partner(faces, f, t, k):
    """the other side of the sheet behind a face of this one"""
    if f.kind == "PLANE":
        return any(g.kind == "PLANE" and _dot(g.n, f.n) < -1 + 1e-7 and abs(_dot(_sub(f.p, g.p), f.n) - t) < 4e-4 * k for g in faces)
    return any(g.kind == "CYLINDER" and g.out == -f.out and _coaxial(f, g, -t * f.out) for g in faces)


def _round(e, flat):
    """an edge in a plane: flat(point) -> [x, y]. [pieces]: {a, b} straight, {a, b, c, w} an arc round c by the angle w, {c, r} a whole circle"""
    from mill import _fit
    if e.kind == "LINE":
        return [{"a": flat(e.at(0)), "b": flat(e.at(1))}]
    if e.kind == "CIRCLE":
        c = flat(_xyz(e.edge.arc_center))
        if e.edge.is_closed:
            return [{"c": c, "r": e.edge.radius}]
        a, b, m = flat(e.at(0)), flat(e.at(1)), flat(e.at(0.02))
        way = 1 if (a[0] - c[0]) * (m[1] - c[1]) - (a[1] - c[1]) * (m[0] - c[0]) > 0 else -1
        return [{"a": a, "b": b, "c": c, "w": way * e.edge.length / e.edge.radius}]

    def at(t):
        x, y = flat(e.at(t))
        dx, dy = flat(tuple(p + q for p, q in zip(e.at(t), _xyz(e.edge.tangent_at(t)))))
        n = math.hypot(dx - x, dy - y) or 1.0
        return x, y, (dx - x) / n, (dy - y) / n
    run, out = [], []
    start = flat(e.at(0))
    _fit(at, 0.0, 1.0, _K[1], run)
    for q in run:
        if len(q) == 5:
            w = math.atan2((start[0] - q[2]) * (q[1] - q[3]) - (start[1] - q[3]) * (q[0] - q[2]), (start[0] - q[2]) * (q[0] - q[2]) + (start[1] - q[3]) * (q[1] - q[3]))
            out.append({"a": start, "b": [q[0], q[1]], "c": [q[2], q[3]], "w": w if w * q[4] > 0 else w + q[4] * math.tau})
        else:
            out.append({"a": start, "b": [q[0], q[1]]})
        start = [q[0], q[1]]
    return out


_K = [1.0, 1e-4]             # one inch in the script's units, and how far an arc may be from the curve it stands for


def _frame(n):
    """right and up in a plane, as one looks at it from outside; along the drawing's own axes where that can be"""
    if abs(n[2]) > 1 - 1e-9:
        return (1.0, 0.0, 0.0), (0.0, 1.0 if n[2] > 0 else -1.0, 0.0)
    u = _unit(_cross((0.0, 0.0, 1.0), n))
    return u, _cross(n, u)


def look(part, inch=None):
    """{"t", "flats", "bends", "sunk", "volume", "area"}, or {"no": why not}, or {"other": it is no sheet}. inch: so many of the
    script's units to one. A flat: {"o", "u", "v", "n": where its x and y are in the part, "edges": pieces of its outline, "area"}. A bend: {"r": radius
    inside, "angle", "up": it turns to the side that is looked at, "folds": [{"flat", "end": 0 or 1: at which end of the bend, "at", "along", "out": in that flat: where the
    bend's zero is, the way of its axis, the way into the bend}], "ends": its own part of the outline as [[how far round, how far along], ...], "z": [from, to], "span": how much sheet it has, as angle times width}"""
    import mill
    k = _K[0] = inch or mill._inch()
    try:
        return _look(part, k)
    except No as e:
        return {"no": str(e)}
    except Other as e:
        return {"other": str(e)}
    except Exception as e:  # noqa: BLE001 (a file with a broken face must not end the page's other work)
        return {"other": f"{type(e).__name__}: {e}"[:200]}


def _look(part, k):
    if len(part.solids()) != 1:
        raise Other("not one body")
    faces, edges = _faces(part)
    base, under, t = _thickness(faces, k)
    if t > MOST * k + 1e-6:
        raise Other("too thick")
    box = part.bounding_box()
    if sorted([box.max.X - box.min.X, box.max.Y - box.min.Y, box.max.Z - box.min.Z])[1] < 2.5 * t:
        raise Other("a bar")
    near = 4e-4 * k
    _K[1] = min(1e-4 * k, 2e-5 * math.sqrt(base.area))
    top, back = _skin(faces, faces.index(base), k), _skin(faces, faces.index(under), k)
    if set(top) & set(back):
        raise No(ROUNDED)
    alone = [f for i in (*top, *back) for f in [faces[i]] if not _partner(faces, f, t, k)]
    for f in sorted(alone, key=lambda f: f.kind != "CYLINDER"):          # (a round one says best what it is)
        if f.kind == "CYLINDER" and f.out > 0 and abs(f.r - t) < near:
            raise No("The inside of a bend has no radius. Draw it with the radius it is bent to, inside and outside")
        raise No(ROUNDED if f.kind == "CYLINDER" and f.out > 0 and f.r < t else "It is not the same thickness all over")
    patches = _patches(faces, top)
    where = {i: n for n, p in enumerate(patches) for i in p}
    flats, bends, number, sunk, less = [], [], {}, [], 0.0
    round_ones = {i for i in (*top, *back) if faces[i].kind == "CYLINDER"}

    def border(p):
        """the edges round a patch, each once, with the face behind it"""
        for i in p:
            for e in faces[i].edges:
                j = next((q for q in e.of if q != i), None)
                if j is None or j in p:
                    continue
                yield i, e, j

    # ---- the flats
    for n, p in enumerate(patches):
        f = faces[p[0]]
        if f.kind != "PLANE":
            continue
        u, v = _frame(f.n)
        number[n] = len(flats)
        flat = lambda q, u=u, v=v: [_dot(q, u), _dot(q, v)]                                 # noqa: E731
        lines, area = [], sum(faces[i].area for i in p)
        for i, e, j in border(p):
            if j in where:
                continue                          # a bend begins here
            g = faces[j]
            if any(abs(_dot(f.n, g.normal(q))) > 4e-3 for q in e.middle()):
                if not (g.kind == "CONE" and e.kind == "CIRCLE" and g.area < 60 * t * t):
                    raise No(_slanted(faces, f, g, e, t, round_ones))
            lines += [{**q, "wall": j} for q in _round(e, flat)]
        flats.append({"o": [_dot(f.p, f.n) * c for c in f.n], "u": u, "v": v, "n": f.n, "edges": lines, "area": area})

    # ---- holes that are wider on one side: the narrowest is cut, the rest is made afterwards
    sides, wide, stepped = {*top, *back}, set(), False
    for q in flats:
        n = q["n"]
        done = set()
        for piece in q["edges"]:
            if "c" not in piece:
                continue
            c = piece["c"]
            at = tuple(a + c[0] * b + c[1] * d for a, b, d in zip(q["o"], q["u"], q["v"]))
            hole, walls = _rings(faces, piece["wall"], sides, at, n, near)
            small = min((min(r["r"]) for r in hole), default=0)
            big = max((max(r["r"]) for r in hole), default=0)
            if not hole or big - small < near:
                continue
            if "r" not in piece and abs(abs(piece["w"]) - math.pi) > 1e-3 and abs(abs(piece["w"]) - math.tau) > 1e-3:
                raise No("It has an opening that is not cut square through the sheet")
            key = (round(c[0] / near), round(c[1] / near))
            if key not in done:
                done.add(key)
                levels = {(round(_dot(_sub(w, at), n), 5), round(s, 5)) for r in hole for w, s in zip(r["ends"], r["r"])}
                seen, more = set(), 0.0
                for r in hole:
                    (z0, r0), (z1, r1) = sorted((_dot(_sub(w, at), n), s) for w, s in zip(r["ends"], r["r"]))
                    if (round(z0, 5), round(z1, 5)) not in seen:
                        seen.add((round(z0, 5), round(z1, 5)))
                        more += math.pi * (z1 - z0) * (r0 * r0 + r0 * r1 + r1 * r1) / 3
                less += more - math.pi * small * small * t
                stepped |= not (_reach(faces, walls, top) and _reach(faces, walls, back))             # (it ends in the sheet)
                wide |= walls
                many = len(sunk)
                narrow = [z for z, s in levels if s < small + near]
                for front in (True, False):
                    here = [r for r in hole if (min(_dot(_sub(w, at), n) for w in r["ends"]) > max(narrow) - near if front else max(_dot(_sub(w, at), n) for w in r["ends"]) < min(narrow) + near)]
                    if not here:
                        continue
                    item = {"flat": flats.index(q), "at": c, "r": small, "wide": max(max(r["r"]) for r in here), "front": front}
                    cone = [r for r in here if abs(r["r"][0] - r["r"][1]) > near]
                    if cone:
                        r = max(cone, key=lambda r: max(r["r"]))
                        item["angle"] = math.degrees(2 * math.atan2(abs(r["r"][0] - r["r"][1]), abs(_dot(_sub(r["ends"][0], r["ends"][1]), n))))
                    else:
                        item["deep"] = -max(narrow) if front else t + min(narrow)
                    sunk.append(item)
                stepped |= len(sunk) == many             # (a groove inside of it)
            if "r" in piece:
                q["area"] += math.pi * (piece["r"] ** 2 - small ** 2)
                piece["r"] = small
            else:
                r0 = math.dist(piece["a"], c)
                q["area"] += abs(piece["w"]) / 2 * (r0 ** 2 - small ** 2)
                for w in ("a", "b"):
                    piece[w] = [c[i] + (piece[w][i] - c[i]) * small / r0 for i in (0, 1)]

        for piece in q["edges"]:
            del piece["wall"]
    # ---- the bends
    volume = sum(q["area"] for q in flats) * t
    for n, p in enumerate(patches):
        f = faces[p[0]]
        if f.kind != "CYLINDER":
            continue
        inside = f.r if f.out < 0 else f.r - t
        folds = [(e, j) for i, e, j in border(p) if j in where]
        if not folds:
            raise No(FORMED)
        for e, _j in folds:
            if e.kind != "LINE" or abs(abs(_dot(_unit(_sub(e.at(1), e.at(0))), f.d)) - 1) > 1e-6:
                raise No("A bend does not begin at a straight line: that can't be bent on a brake")
        d = f.d
        zero = f.radial(folds[0][0].at(0.5))
        side = _cross(d, zero)
        turn = lambda q: math.atan2(_dot(f.radial(q), side), _dot(f.radial(q), zero))          # noqa: E731
        every = [turn(e.at(s)) for _i, e, _j in border(p) for s in (0, 0.1, 0.3, 0.5, 0.7, 0.9, 1)]
        low, high = min(every), max(every)
        if low < -1e-6 and high > 1e-6 or high - low > HEM:
            raise No("A bend goes right back on itself (a hem), or is rolled up: how long that is in the flat depends on how it is pressed. Ask the bending shop for the flat length and draw it flat")
        if high < 1e-6:
            d = tuple(-c for c in d)
            side = tuple(-c for c in side)
            high = -low
        angle = high
        if angle < math.radians(0.5):
            raise No("A bend is less than half a degree")
        ways = []
        for e, j in folds:
            a = turn(e.at(0.5))
            end = 0 if abs(a) < 1e-4 else 1 if abs(a - angle) < 1e-4 else None
            if end is None:
                raise No("Bends meet each other: that can't be laid flat")
            q = flats[number[where[j]]]
            rad = f.radial(e.at(0.5))
            into = _cross(d, rad)
            into = into if end == 0 else tuple(-c for c in into)
            here = tuple(a + s * b for a, s, b in zip(f.p, (f.r,) * 3, rad))
            here = tuple(a - _dot(here, d) * b for a, b in zip(here, d))
            two = lambda w, q=q: [_dot(w, q["u"]), _dot(w, q["v"])]                          # noqa: E731
            one = {"flat": number[where[j]], "end": end, "at": two(here), "along": two(d), "out": two(into)}
            zs = sorted(_dot(e.at(s), d) for s in (0, 1))
            same = next((w for w in ways if w["flat"] == one["flat"] and w["end"] == end), None)
            if same:
                same["z"].append(zs)
            else:
                ways.append({**one, "z": [zs]})
        if {w["end"] for w in ways} != {0, 1}:
            raise No("It ends in a curve with no flat after it: a brake can't hold that")
        ends = []
        for i, e, j in border(p):
            if j in where:
                continue
            g = faces[j]
            pts = [e.at(s / 48) for s in range(49)] if e.kind != "CIRCLE" else [e.at(0), e.at(1)]
            for q in [e.at(s) for s in (0.05, 0.2, 0.4, 0.5, 0.6, 0.8, 0.95)]:
                if abs(_dot(f.radial(q), g.normal(q))) > 4e-3:
                    raise No(ACROSS)
            ends.append([[max(0.0, min(angle, turn(q))), _dot(q, d)] for q in pts])
        for w in _back_edges(faces, back, f, t):
            for q in w[1]:
                if abs(_dot(f.radial(q), faces[w[0]].normal(q))) > 4e-3:
                    raise No(ACROSS)
        zs = [q[1] for e in ends for q in e] + [z for w in ways for s in w["z"] for z in s]
        span = sum(faces[i].area for i in p) / f.r
        volume += span * ((inside + t) ** 2 - inside ** 2) / 2
        bends.append({"r": inside, "angle": math.degrees(angle), "up": f.out < 0, "folds": ways, "ends": ends, "z": [min(zs), max(zs)], "span": span})
    if not flats:
        raise Other("no flat")
    # ---- every edge on the back is cut square as well
    for i in back:
        f = faces[i]
        if f.kind != "PLANE":
            continue
        for e in f.edges:
            for j in e.of:
                if j in back or j == i:
                    continue
                g = faces[j]
                if any(abs(_dot(f.n, g.normal(q))) > 4e-3 for q in e.middle()) and not (g.kind == "CONE" and e.kind == "CIRCLE"):
                    raise No(_slanted(faces, f, g, e, t, round_ones))
    volume -= less
    whole = part.volume
    if abs(volume - whole) > 2e-5 * whole + 1e-6 * k ** 3:
        rest = [f for i, f in enumerate(faces) if i not in top and i not in back and f.kind == "PLANE" and f.area > 4 * t * t]
        if any(f is not g and _dot(f.n, g.n) < -1 + 1e-9 and abs(abs(_dot(_sub(f.p, g.p), f.n)) - t) < near and min(f.area, g.area) > 0.25 * max(f.area, g.area) for f in rest for g in rest):
            raise No("Its corners have no radius. Draw the bends with the radius they are bent to, inside and outside")
        if not bends and (volume > 1.5 * whole or volume < whole / 1.5):
            raise Other("not one thickness")
        raise No(STEPPED)
    # ---- and there is nothing else on it or in it: what is small against a big sheet does not show in the volume
    for i in range(len(faces)):
        if not stepped and i not in sides and i not in wide:
            walls = _along(faces, i, sides)
            stepped = not (_reach(faces, walls, top) and _reach(faces, walls, back))
    if stepped:
        raise No(STEPPED)
    return {"t": t, "flats": flats, "bends": bends, "sunk": sunk, "volume": whole, "area": sum(q["area"] for q in flats)}


STEPPED = "It is not one thickness all over: it has a step, a pocket, or a hole that does not go through"
ACROSS = "A hole or a cut goes through a bend in a way that no hole in the flat sheet gives. Cut it after bending, or move it away from the bend"


def _slanted(faces, f, g, e, t, round_ones) -> str:
    """why the face g beside the flat f is no square cut"""
    if any(j in round_ones for q in g.edges for j in q.of):
        return ACROSS
    if g.kind not in ("PLANE", "CYLINDER") and g.area > 10 * t * t:
        return FORMED
    return ROUNDED if _dot(f.n, g.normal(e.at(0.5))) > 0 else "It has an edge or an opening that is not cut square through the sheet"


def _off(q, p, d):
    v = _sub(q, p)
    s = _dot(v, d)
    return math.sqrt(max(0.0, _dot(v, v) - s * s))


def _rings(faces, first, sides, at, n, near):
    """the walls of an opening from this one on, through the sheet: those round its axis, each with a circle at both ends: [{"ends": [centre, centre],
    "r": [radius, radius]}], and all their numbers. A corner or a disc round the same middle is none of them: they hang together by their circles"""
    out, seen, todo = [], {first}, [first]
    while todo:
        i = todo.pop()
        f, ends = faces[i], []
        for e in f.edges:
            if e.kind != "CIRCLE" or _off(_xyz(e.edge.arc_center), at, n) > near:
                continue
            c, r = _xyz(e.edge.arc_center), e.edge.radius
            if not any(math.dist(c, a) < near / 10 and abs(r - b) < near / 10 for a, b in ends):
                ends.append((c, r))
            for j in e.of:
                if j not in seen and j not in sides and faces[j].kind in ("CYLINDER", "CONE", "PLANE"):
                    seen.add(j)
                    todo.append(j)
        if f.kind != "PLANE" and len(ends) == 2 and math.dist(ends[0][0], ends[1][0]) > near / 10:
            out.append({"ends": [ends[0][0], ends[1][0]], "r": [ends[0][1], ends[1][1]]})
    return out, seen


def _reach(faces, walls, side) -> bool:
    """one of these faces has an edge on that side of the sheet"""
    return any(j in side for i in walls for e in faces[i].edges for j in e.of)


def _along(faces, first, sides):
    """a wall, with the faces that go on from it without a corner"""
    seen, todo = {first}, [first]
    while todo:
        i = todo.pop()
        for e in faces[i].edges:
            for j in e.of:
                if j not in seen and j not in sides and all(_dot(faces[i].normal(q), faces[j].normal(q)) > 0.99985 for q in e.middle()):
                    seen.add(j)
                    todo.append(j)
    return seen


def _back_edges(faces, back, f, t):
    """points along the free edges of what is behind a bend: [(the wall's number, [point])]"""
    out = []
    for i in back:
        g = faces[i]
        if g.kind != "CYLINDER" or not _coaxial(f, g, -t * f.out):
            continue
        for e in g.edges:
            for j in e.of:
                if j != i and j not in back:
                    out.append((j, [e.at(s) for s in (0.05, 0.2, 0.4, 0.5, 0.6, 0.8, 0.95)]))
    return out


# ------------------------------------------------------------------ and back: the flat as a solid
def flat_solid(loops, t):
    """loops: the outline first, then its openings, each a list of pieces as sheet_flat.js has them"""
    from build123d import Edge, Face, Vector, Wire, extrude

    def wire(loop):
        if len(loop) == 1 and "r" in loop[0] and "a" not in loop[0]:
            from build123d import Plane
            return Wire([Edge.make_circle(loop[0]["r"], Plane(origin=(*loop[0]["c"], 0)))])
        out = []
        for s in loop:
            if s.get("c"):
                (x, y), (cx, cy), w = s["a"], s["c"], s["w"] / 2
                m = (cx + (x - cx) * math.cos(w) - (y - cy) * math.sin(w), cy + (x - cx) * math.sin(w) + (y - cy) * math.cos(w))
                out.append(Edge.make_three_point_arc(Vector(x, y, 0), Vector(*m, 0), Vector(*s["b"], 0)))
            else:
                out.append(Edge.make_line(Vector(*s["a"], 0), Vector(*s["b"], 0)))
        return Wire(out)
    face = Face(wire(loops[0]), [wire(q) for q in loops[1:]])
    if face.normal_at().Z < 0:
        face = -face
    return extrude(face, amount=t, dir=(0, 0, 1))


def flat_step(loops, t, inch):
    """{"step": the text of a STEP file of the flat part, in millimetres, "volume": in the units given}. inch: so many of those to one"""
    import os
    import tempfile

    from build123d import export_step, scale
    solid = flat_solid(loops, t)
    by = 25.4 / inch
    path = os.path.join(tempfile.gettempdir(), "flat.step")
    export_step(scale(solid, by) if abs(by - 1) > 1e-9 else solid, path)
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            return {"step": f.read(), "volume": solid.volume}
    finally:
        os.unlink(path)
