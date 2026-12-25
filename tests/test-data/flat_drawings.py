#!/usr/bin/env python3
"""Draws plates as DXF files with known answers, for test_dxf.py: flat_drawings.py FOLDER HOW_MANY

Every version from R12 to R2018, inches and millimetres and files that don't say which, outlines and shapes as loose lines and
arcs in any order and either way round, as polylines with bulges, as blocks (turned, scaled, in rows), drawn from below, as
ellipses and splines; with counterbores, threads as two circles, islands, slots over the edge, lines across the plate, layers
that name a depth, and round it all what drawings have: dimensions, notes, center lines. FOLDER/answers.json has for each
{units, says: whether the file says so, thickness, volume, holes, sets: depths that are not in the drawing}.
Needs ezdxf (build123d brings it)."""
import json
import math
import os
import random
import sys

import ezdxf
from ezdxf.math import closed_uniform_bspline

OUT, HOW_MANY = sys.argv[1], int(sys.argv[2])
VERSIONS = ["R12", "R2000", "R2004", "R2007", "R2010", "R2013", "R2018"]
AS = ["lines", "polyline", "comes back", "old polyline", "block", "scaled block", "from below"]
ROUND = ["circle", "circle", "arcs", "bulges", "block", "from below", "short lines"]
CORNER = math.tan(math.pi / 8)          # the bulge of a quarter turn


class Loop:
    """points (x, y, bulge to the next one)"""
    def __init__(self, pts):
        self.pts = [(float(x), float(y), float(b)) for x, y, b in pts]

    def pairs(self):
        return zip(self.pts, self.pts[1:] + self.pts[:1])

    def area(self):
        a = 0
        for (x0, y0, b), (x1, y1, _) in self.pairs():
            a += (x0 * y1 - x1 * y0) / 2
            if b:
                w = 4 * math.atan(abs(b))
                r = math.hypot(x1 - x0, y1 - y0) / 2 / math.sin(w / 2)
                a += math.copysign(r * r * (w - math.sin(w)) / 2, b)
        return abs(a)

    def at(self, x, y, deg=0):
        c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
        return Loop([(c * a - s * b + x, s * a + c * b + y, u) for a, b, u in self.pts])


def points(*pts):
    return Loop([(x, y, 0) for x, y in pts])


def rectangle(w, h, r=0):
    a, b = w / 2, h / 2
    if not r:
        return points((-a, -b), (a, -b), (a, b), (-a, b))
    return Loop([(-a + r, -b, 0), (a - r, -b, CORNER), (a, -b + r, 0), (a, b - r, CORNER), (a - r, b, 0), (-a + r, b, CORNER), (-a, b - r, 0), (-a, -b + r, CORNER)])


def slot(long, wide):
    a = long / 2 - wide / 2
    return Loop([(-a, -wide / 2, 0), (a, -wide / 2, 1), (a, wide / 2, 0), (-a, wide / 2, 1)])


def rounded(pts, radii):
    """a polygon with its corners rounded, the inside ones as well"""
    out = []
    for i, (p, r) in enumerate(zip(pts, radii)):
        a, b = pts[i - 1], pts[(i + 1) % len(pts)]
        if not r:
            out.append((*p, 0))
            continue
        u, v = ([(q[k] - p[k]) / math.dist(q, p) for k in (0, 1)] for q in (a, b))
        angle = math.acos(u[0] * v[0] + u[1] * v[1])
        d, side = r / math.tan(angle / 2), -1 if u[0] * v[1] - u[1] * v[0] > 0 else 1
        out += [(p[0] + u[0] * d, p[1] + u[1] * d, side * math.tan((math.pi - angle) / 4)), (p[0] + v[0] * d, p[1] + v[1] * d, 0)]
    return Loop(out)


class Sheet:
    def __init__(self, rnd, version, says, k):
        self.rnd, self.version, self.k = rnd, version, k            # k: so many units to an inch
        self.doc = ezdxf.new(version)
        self.space = self.doc.modelspace()
        self.doc.header["$INSUNITS"] = {"inch": 1, "mm": 4, "": 0}[says] if version != "R12" else 0
        self.zero = (0, 0)
        self.loose = []            # lines and arcs, put in at the end in any order
        self.blocks = 0

    def layer(self, name):
        if name != "0" and name not in self.doc.layers:
            self.doc.layers.add(name)
        return {"layer": name}

    def loop(self, loop, how, layer="0", hair=0):
        pts, on = [(x + self.zero[0], y + self.zero[1], b) for x, y, b in loop.pts], self.layer(layer)
        new = self.version != "R12"
        if self.rnd.random() < 0.3:                                 # the other way round
            pts = pts[::-1]
            pts = [(x, y, -pts[(i + 1) % len(pts)][2]) for i, (x, y, _) in enumerate(pts)]
        if how == "polyline" and new:
            self.space.add_lwpolyline(pts, format="xyb", close=True, dxfattribs=on)
        elif how == "comes back" and new:
            self.space.add_lwpolyline([*pts, (*pts[0][:2], 0)], format="xyb", dxfattribs=on)
        elif how in ("polyline", "comes back", "old polyline"):
            self.space.add_polyline2d(pts, format="xyb", close=True, dxfattribs=on)
        elif how in ("block", "scaled block"):
            self.blocks += 1
            name, k, deg = f"B{self.blocks}", 2.0 if how == "scaled block" else 1, self.rnd.choice([0, 30, 90, 200])
            c, s, (x0, y0, _) = math.cos(math.radians(-deg)), math.sin(math.radians(-deg)), pts[0]
            inside = [((c * (x - x0) - s * (y - y0)) / k + 3, (s * (x - x0) + c * (y - y0)) / k + 4, b) for x, y, b in pts]
            self.pieces(self.doc.blocks.new(name, base_point=(3, 4)), inside, {"layer": "0"})
            self.space.add_blockref(name, (x0, y0), dxfattribs={**on, "xscale": k, "yscale": k, "rotation": deg})
        elif how == "from below" and new:
            self.space.add_lwpolyline([(-x, y, -b) for x, y, b in pts], format="xyb", close=True, dxfattribs={**on, "extrusion": (0, 0, -1)})
        else:
            self.pieces(self.space, pts, on, hair=hair)
            if self.rnd.random() < 0.2:
                self.loose.append(self.loose[-1])                    # drawn twice

    def pieces(self, space, pts, on, hair=0):
        off = lambda v: v + self.rnd.uniform(-hair, hair)  # noqa: E731
        for (x0, y0, b), (x1, y1, _) in Loop(pts).pairs():
            if b:
                k = (1 - b * b) / (4 * b)
                c = ((x0 + x1) / 2 - (y1 - y0) * k, (y0 + y1) / 2 + (x1 - x0) * k)
                ends = [math.degrees(math.atan2(y - c[1], x - c[0])) for x, y in ((x0, y0), (x1, y1))]
                self.loose.append((space, "arc", (c, math.dist(c, (x0, y0)), *(ends if b > 0 else ends[::-1])), on))
            else:
                ends = [(off(x0), off(y0)), (off(x1), off(y1))]
                self.loose.append((space, "line", ends if self.rnd.random() < 0.5 else ends[::-1], on))

    def circle(self, x, y, d, how="circle", layer="0"):
        x, y, r, on, new = x + self.zero[0], y + self.zero[1], d / 2, self.layer(layer), self.version != "R12"
        if how == "arcs":
            self.loose += [(self.space, "arc", ((x, y), r, a, a + 180), on) for a in (0, 180)]
        elif how == "bulges" and new:
            self.space.add_lwpolyline([(x - r, y, 1), (x + r, y, 1)], format="xyb", close=True, dxfattribs=on)
        elif how == "short lines":
            self.space.add_polyline2d([(x + r * math.cos(math.radians(a)), y + r * math.sin(math.radians(a))) for a in range(0, 360, 10)], close=True, dxfattribs=on)
        elif how == "block":
            name = f"HOLE{d:g}".replace(".", "_")
            if name not in self.doc.blocks:
                self.doc.blocks.new(name).add_circle((0, 0), r)
            self.space.add_blockref(name, (x, y), dxfattribs=on)
        elif how == "from below":
            self.space.add_circle((-x, y), r, dxfattribs={**on, "extrusion": (0, 0, -1)})
        else:
            self.space.add_circle((x, y), r, dxfattribs=on)

    def save(self, path):
        self.rnd.shuffle(self.loose)
        for space, kind, what, on in self.loose:
            (space.add_line if kind == "line" else space.add_arc)(*what, dxfattribs=on)
        self.doc.saveas(path)


def text(v):
    return f"{v:.4f}".rstrip("0").rstrip(".")


def draw(i):
    rnd, version = random.Random(1000 + i), VERSIONS[i % 7]
    says = rnd.choice(["inch", "inch", "mm"]) if i % 6 else ""
    metric = says == "mm" or (says == "" and rnd.random() < 0.5)
    k = 25.4 if metric else 1
    u = 24 if metric else 1            # about an inch, in round numbers
    size = lambda lo, hi: round(rnd.uniform(lo, hi) * 8) / 8 * u  # noqa: E731
    W, H, t = size(4, 9), size(3, 6), size(0.25, 0.75)
    kind = i % 10
    if kind == 5:
        W, H = max(W, H), min(W, H)
    s = Sheet(rnd, version, says, k)
    s.zero = rnd.choice([(0, 0), (0, 0), (round(rnd.uniform(-200, 200), 2), round(rnd.uniform(5, 300), 2)), (-W / 2, -H / 2)])
    how = rnd.choice(AS)

    # the plate, and where there is room on it (x0, y0, x1, y1)
    room, plate, area = [0.3 * u, 0.3 * u, W - 0.3 * u, H - 0.3 * u], None, 0
    middle = (W / 2 + s.zero[0], H / 2 + s.zero[1])
    if kind == 0:
        plate = rectangle(W, H).at(W / 2, H / 2)
    elif kind == 1:
        plate = rectangle(W, H, 0.375 * u).at(W / 2, H / 2)
    elif kind in (2, 3):
        pts = [(0, 0), (W, 0), (W, H / 2), (W * 0.6, H / 2), (W * 0.6, H), (0, H)]
        plate = points(*pts) if kind == 2 else rounded(pts, [0.25 * u, 0.5 * u, 0.25 * u, 0.375 * u, 0.25 * u, 0])
        room = [0.4 * u, 0.4 * u, W - 0.5 * u, H / 2 - 0.3 * u]
    elif kind == 4:
        W = H = min(W, H)
        s.circle(W / 2, H / 2, W, rnd.choice(["circle", "arcs", "bulges"]))
        area, room = math.pi * W * W / 4, [W * 0.2, W * 0.2, W * 0.8, W * 0.8]
    elif kind == 5:
        area, room = math.pi * W * H / 4, [W * 0.22, H * 0.22, W * 0.78, H * 0.78]
        if version == "R12":                                         # a circle made longer one way than the other
            s.doc.blocks.new("E").add_circle((0, 0), 1)
            s.space.add_blockref("E", middle, dxfattribs={"xscale": W / 2, "yscale": H / 2})
        elif rnd.random() < 0.5:
            s.space.add_ellipse(middle, (W / 2, 0), H / W)
        else:
            s.space.add_ellipse(middle, (W / 2, 0), H / W, 0, math.pi)
            s.space.add_ellipse(middle, (W / 2, 0), H / W, math.pi, 2 * math.pi)
    elif kind == 6:
        plate, room = slot(W, H / 2).at(W / 2, H / 4), [H / 4, 0.3 * u, W - H / 4, H / 2 - 0.3 * u]
    elif kind == 7:
        pts = [(0, 0), (W, 0), (W, H), (W * 0.65, H), (W * 0.65, H - 0.75 * u), (W * 0.35, H - 0.75 * u), (W * 0.35, H), (0, H)]
        plate, room = rounded(pts, [q * u for q in (0, 0.5, 0.25, 0, 0.1875, 0.1875, 0, 0.25)]), [0.3 * u, 0.3 * u, W - 0.5 * u, H - 1.05 * u]
    elif kind == 8:
        turns = [n * math.pi / 6 for n in range(12)]
        curve = closed_uniform_bspline([(middle[0] + 0.475 * W * math.cos(a) * (1 + 0.12 * math.sin(3 * a)), middle[1] + 0.475 * H * math.sin(a) * (1 + 0.1 * math.cos(2 * a))) for a in turns], 4)
        many = 600 if version == "R12" else 20000
        on = list(curve.points([3 + 12 * n / many for n in range(many)]))
        if version == "R12":
            s.space.add_polyline2d(on, close=True)
        else:
            s.space.add_spline().apply_construction_tool(curve)
        area, room = abs(sum(a.x * b.y - b.x * a.y for a, b in zip(on, on[1:] + on[:1]))) / 2, [W * 0.25, H * 0.25, W * 0.75, H * 0.75]
    else:
        plate, room = Loop([(0, 0, 0), (W, 0, 0), (W, H * 0.6, 0.3), (W * 0.5, H, 0), (0, H, -0.25)]), [0.9 * u, 0.3 * u, W - 0.3 * u, H * 0.6 - 0.3 * u]
    if plate:
        s.loop(plate, how, rnd.choice(["0", "OUTLINE", "PROFILE"]), hair=rnd.choice([0, 2e-4 * k]) if kind else 0)        # (ends that miss each other by a hair)
        area = plate.area()

    volume, holes, sets, taken = area * t, 0, [], []

    def place(w, h):
        """a free place for something this big, or None"""
        for _ in range(200):
            x, y = (round(rnd.uniform(room[a] + q / 2, max(room[a] + q / 2, room[a + 2] - q / 2)) / u * 16) / 16 * u for a, q in ((0, w), (1, h)))
            b = (x - w / 2 - 0.12 * u, y - h / 2 - 0.12 * u, x + w / 2 + 0.12 * u, y + h / 2 + 0.12 * u)
            if x + w / 2 <= room[2] + 1e-9 and y + h / 2 <= room[3] + 1e-9 and all(b[0] >= q[2] or b[2] <= q[0] or b[1] >= q[3] or b[3] <= q[1] for q in taken):
                taken.append(b)
                return x, y
        return None

    half = round(t / u * 8) / 16 * u
    shapes = ["pocket", "slot", "turned", "counterbore", "island", "window", "rows", "thread", "ellipse", "blind", "over the edge", "area"]
    for what in rnd.sample(shapes, rnd.randint(2, 5)):
        drawn, named = rnd.choice(AS), rnd.random() < 0.5
        if what == "pocket":
            w, h, r = size(0.75, 1.5), size(0.5, 1), rnd.choice([0.125, 0.1875]) * u
            p = place(w, h)
            if p:
                layer = rnd.choice([f"POCKET_{half:.4f}" if not metric or half % 1 else f"POCKET_{half:g}MM", f"{text(half)} DEEP", f"Z-{text(half)}"]) if named else "0"
                s.loop(rectangle(w, h, r).at(*p), drawn, layer)
                volume -= rectangle(w, h, r).area() * half
                if not named:
                    sets.append({"kind": "pocket", "has": text(w), "depth": text(half)})
        elif what == "slot":
            w, up = size(0.75, 1.75), rnd.random() < 0.3
            p = place(0.25 * u, w) if up else place(w, 0.25 * u)
            if p:
                s.loop(slot(w, 0.25 * u).at(*p, 90 if up else 0), drawn)
                volume -= slot(w, 0.25 * u).area() * t
        elif what == "turned":
            p = place(1.1 * u, 1.1 * u)
            if p:
                one = rnd.choice([slot(u, 0.375 * u), rectangle(u, 0.375 * u, 0.125 * u)])
                s.loop(one.at(*p, rnd.choice([15, 30, 45, 60, 110])), drawn)
                volume -= one.area() * t
        elif what in ("counterbore", "thread"):
            for _ in range(rnd.randint(1, 3)):
                p = place(0.65 * u, 0.65 * u)
                if not p:
                    break
                holes += 1
                if what == "counterbore":
                    big, small = (15, 9) if metric else (0.625, 0.3906)
                    s.circle(*p, big, "circle", f"CBORE {text(half)} DEEP")
                    s.circle(*p, small, rnd.choice(["circle", "arcs", "block"]))
                    volume -= math.pi / 4 * (big ** 2 * half + small ** 2 * (t - half))
                else:                                               # its outside, or most of it, round the tap drill's hole
                    big, small = (8, 6.75) if metric else (0.375, 0.3125)
                    if rnd.random() < 0.5:
                        s.circle(*p, big)
                    else:
                        s.space.add_arc((p[0] + s.zero[0], p[1] + s.zero[1]), big / 2, 10, 280)
                    s.circle(*p, small)
                    volume -= math.pi / 4 * small ** 2 * t
        elif what == "island":
            p = place(1.25 * u, 1.25 * u)
            if p:
                pocket, island = rectangle(1.25 * u, 1.25 * u, 0.1875 * u), rectangle(0.375 * u, 0.25 * u, 0.0625 * u)
                s.loop(pocket.at(*p), drawn, f"POCKET {text(half)} DEEP")
                volume -= pocket.area() * half
                inside = rnd.choice(["island", "hole", ""])
                if inside == "island":
                    s.loop(island.at(*p), rnd.choice(AS))
                    volume += island.area() * half
                elif inside == "hole":
                    s.circle(*p, 0.25 * u)
                    volume -= math.pi / 4 * (0.25 * u) ** 2 * (t - half)
                    holes += 1
        elif what == "window":
            p = place(0.8 * u, 0.8 * u)
            if p:
                one = points((0, 0), (0.8 * u, 0), (0.8 * u, 0.5 * u), (0.4 * u, 0.8 * u), (0, 0.5 * u))
                s.loop(one.at(p[0] - 0.4 * u, p[1] - 0.4 * u), drawn)
                volume -= one.area() * t
        elif what == "rows":
            nx, ny, d, by = rnd.randint(2, 4), rnd.randint(1, 3), rnd.choice([3.3, 5] if metric else [0.125, 0.1875]), 0.375 * u
            p = place((nx - 1) * by + d, (ny - 1) * by + d)
            if p:
                x0, y0 = p[0] - (nx - 1) * by / 2, p[1] - (ny - 1) * by / 2
                if version != "R12" and rnd.random() < 0.5:
                    s.doc.blocks.new("ROWS").add_circle((0, 0), d / 2)
                    s.space.add_blockref("ROWS", (x0 + s.zero[0], y0 + s.zero[1]), dxfattribs={"column_count": nx, "row_count": ny, "column_spacing": by, "row_spacing": by})
                else:
                    for a in range(nx):
                        for b in range(ny):
                            s.circle(x0 + a * by, y0 + b * by, d, rnd.choice(ROUND[:-1]))
                volume -= nx * ny * math.pi / 4 * d * d * t
                holes += nx * ny
        elif what == "ellipse" and version != "R12":
            p = place(u, 0.6 * u)
            if p:
                s.space.add_ellipse((p[0] + s.zero[0], p[1] + s.zero[1]), (0.5 * u, 0), 0.6)
                volume -= math.pi * 0.5 * 0.3 * u * u * t
        elif what == "blind":
            d = rnd.choice([6, 8] if metric else [0.25, 0.3125])
            p, deep = place(d, d), 1.25 * d
            if p:
                s.circle(*p, d, rnd.choice(ROUND), f"{text(deep)}_DEEP")
                holes += 1
                volume -= math.pi / 4 * d * d * min(deep, t)
                if deep + 0.31 * d < t - 0.01 * k:                    # the drill's point under it
                    volume -= math.pi / 12 * d * d * 0.30043 * d
        elif what == "over the edge" and kind in (0, 1, 7):
            x = round(rnd.uniform(u, W - u) / u * 16) / 16 * u
            if all(x + 0.4 * u <= q[0] or x - 0.4 * u >= q[2] or 0.8 * u <= q[1] for q in taken):
                taken.append((x - 0.4 * u, -u, x + 0.4 * u, 0.8 * u))
                s.loop(Loop([(x - 0.2 * u, -0.3 * u, 0), (x + 0.2 * u, -0.3 * u, 0), (x + 0.2 * u, 0.4 * u, 1), (x - 0.2 * u, 0.4 * u, 0)]), "polyline" if drawn == "lines" else drawn)
                volume -= (0.16 + math.pi * 0.02) * u * u * t
        elif what == "area" and kind == 0 and how == "lines" and all(q[0] >= 0.5 * u for q in taken):
            x = 0.375 * u                                             # a line across the plate, and a step at one side of it
            s.space.add_line((x + s.zero[0], s.zero[1]), (x + s.zero[0], H + s.zero[1]))
            taken.append((-u, -u, 0.4 * u, H + u))
            sets.append({"kind": "area", "has": text(x), "depth": text(half)})
            volume -= x * H * half

    if rnd.random() < 0.7:
        on = s.layer("DIM")
        s.space.add_linear_dim(base=(s.zero[0], s.zero[1] - u), p1=s.zero, p2=(s.zero[0] + W, s.zero[1]), dxfattribs=on).render()
        s.space.add_text(f"{text(t)} THK" if rnd.random() < 0.5 else "NOTE", dxfattribs=on)
    if rnd.random() < 0.4 and version != "R12":
        s.doc.linetypes.add("CENTERX", [1, 0.5, -0.25])
        s.space.add_line((s.zero[0] - u, s.zero[1] + H / 2), (s.zero[0] + W + u, s.zero[1] + H / 2), dxfattribs={"linetype": "CENTERX"})
    name = f"d{i:03d}_{version}"
    s.save(f"{OUT}/{name}.dxf")
    return name, {"units": "mm" if metric else "inch", "says": says != "" and version != "R12", "thickness": text(t), "volume": volume, "holes": holes, "sets": sets}


os.makedirs(OUT, exist_ok=True)
with open(f"{OUT}/answers.json", "w", encoding="utf-8") as f:
    json.dump(dict(draw(i) for i in range(HOW_MANY)), f, indent=1)
