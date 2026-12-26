"""gear_teeth: gears, racks, clock wheels and toothed belt pulleys, for the PART tab's build123d scripts. mill.py hands these on:

    part = spur_gear(teeth=24, size="8 DP", width=0.5, bore=0.625)
    ring_gear(...)   gear_rack(...)   clock_wheel(...)   belt_pulley(...)

What is asked has the names of the sizes in the examples (examples/parts/spur_gear.py ...), so that what can't be is said at its field: "At teeth: ...".

The tooth form is the true one, worked out here in millimetres:
  - spur gear: what a rack with straight sides cuts when the gear rolls along it: an involute, and in the root the curve that the rack's rounded tip leaves (a trochoid's parallel).
    The tip is as round as the end mill that is to cut the spaces, and goes as much deeper as that needs, so nothing is left in the root that a mate could run into.
  - ring gear: the involute from the inside, rounded into its root by the end mill's radius, with that round part out of the mate's reach.
  - clock wheels: BS 978 part 2, arcs on radial flanks.   - belt pulleys: the grooves of the standards, or of makers' drawings (BELTS says which).
Curves become arcs that lie within FINE of them (0.002 mm, 0.00008 in) and go into one another without a corner.
The first half needs nothing but Python (test_gears.py holds it against makers' tables and turns the pairs); what makes a body imports build123d.
"""
from __future__ import annotations

import math
from math import acos, asin, atan2, cos, degrees, hypot, pi, radians, remainder, sin, sqrt, tan

from machine_parts import KEYS_MM, Unit, key_for, made_in

FINE = 0.002              # mm: how far an arc may lie from the true curve
IN = 25.4
MILLS = [("1/2", 12.7), ("3/8", 9.525), ("1/4", 6.35), ("3/16", 4.7625), ("1/8", 3.175), ("7/64", 2.778125), ("3/32", 2.38125), ("5/64", 1.984375), ("1/16", 1.5875), ("3/64", 1.190625), ("1/32", 0.79375),
         ("6 mm", 6.0), ("5 mm", 5.0), ("4 mm", 4.0), ("3 mm", 3.0), ("2.5 mm", 2.5), ("2 mm", 2.0), ("1.5 mm", 1.5), ("1 mm", 1.0), ("0.8 mm", 0.8), ("0.5 mm", 0.5)]


def roomy(d: float) -> float:
    """how wide a space is at least that an end mill of this diameter goes through: there has to be room for a last cut along either side"""
    return d + max(0.03 * d, min(0.27, 0.11 * d))



def _need(ok, says: str, name: str = "") -> None:
    """need() of mill.py"""
    if not ok:
        raise ValueError(f"At {name}: {says}" if name else str(says))


def inv(a: float) -> float:
    return tan(a) - a


def uninv(v: float) -> float:
    """the angle whose involute function is v"""
    if not v > 0:
        raise ValueError("there is no such angle")
    a = (3 * v) ** (1 / 3) if v < 1 else 1.2
    for _ in range(60):
        step = (inv(a) - v) / tan(a) ** 2
        a -= step
        if abs(step) < 1e-15:
            break
    return a


# ------------------------------------------------------------------ curves as arcs: each piece is (point, direction) at some places, and what lies between
def _biarc(p0, d0, p1, d1):
    """two arcs from p0 to p1 with these directions at the ends, as [(from, over, to)], or None where there are none"""
    v = (p1[0] - p0[0], p1[1] - p0[1])
    t = (d0[0] + d1[0], d0[1] + d1[1])
    vt, vv, dd = v[0] * t[0] + v[1] * t[1], v[0] ** 2 + v[1] ** 2, 2 * (1 - d0[0] * d1[0] - d0[1] * d1[1])
    if dd < 1e-14:
        if vt <= 0:
            return None
        k = vv / (2 * vt)
    else:
        k = (-vt + sqrt(vt * vt + dd * vv)) / dd
    m = ((p0[0] + p1[0] + k * (d0[0] - d1[0])) / 2, (p0[1] + p1[1] + k * (d0[1] - d1[1])) / 2)
    return [_arc(p0, d0, m), _arc(p1, (-d1[0], -d1[1]), m)[::-1]]


def _arc(p, d, q):
    """the arc from p with this direction to q: (p, over, q)"""
    v = (q[0] - p[0], q[1] - p[1])
    a = atan2(d[0] * v[1] - d[1] * v[0], d[0] * v[0] + d[1] * v[1])          # half of the angle it turns by
    return (p, ((p[0] + q[0]) / 2 + tan(a / 2) * v[1] / 2, (p[1] + q[1]) / 2 - tan(a / 2) * v[0] / 2), q)


def _middle(a, b, c):
    """the middle and radius of the arc through three points, or None for a straight one"""
    d = 2 * ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
    if abs(d) < 1e-12:
        return None
    u, w = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2, (c[0] - a[0]) ** 2 + (c[1] - a[1]) ** 2
    x, y = ((c[1] - a[1]) * u - (b[1] - a[1]) * w) / d, ((b[0] - a[0]) * w - (c[0] - a[0]) * u) / d
    return (a[0] + x, a[1] + y), hypot(x, y)


def as_arcs(at, a: float, b: float, fine: float = FINE) -> list:
    """The curve at(t) -> (x, y) from a to b, in arcs: [(from, over, to)], each within fine of it"""
    e = (b - a) * 1e-6

    def way(t):
        p, q = at(t - e if abs(t - b) < abs(e) else t), at(t if abs(t - b) < abs(e) else t + e)
        n = hypot(q[0] - p[0], q[1] - p[1])
        return ((q[0] - p[0]) / n, (q[1] - p[1]) / n)

    def off(s, t):
        """(the two arcs between two places, how far they lie from the curve)"""
        got = _biarc(at(s), way(s), at(t), way(t))
        if not got:
            return None, 9.0
        both, far = [_middle(*q) for q in got], 0.0
        for i in range(1, 12):
            p = at(s + (t - s) * i / 12)
            far = max(far, min(abs(hypot(p[0] - c[0][0], p[1] - c[0][1]) - c[1]) if c else 0.0 for c in both))
        return got, far
    # as few as will do, each as long as it can be
    out, s = [], a
    for _ in range(400):
        lo, hi, best = 0.0, b - s, None
        got, far = off(s, b)
        if far < fine:
            return out + got
        for _ in range(12):
            c = (lo + hi) / 2
            got, far = off(s, s + c)
            if far < fine:
                lo, best = c, got
            else:
                hi = c
        if not best:
            break
        out += best
        s += lo
    raise ValueError("The teeth can't be drawn with these sizes")


def _round(c, r, a, b):
    """an arc round c from the angle a to b"""
    on = lambda t: (c[0] + r * cos(t), c[1] + r * sin(t))          # noqa: E731
    return (on(a), on((a + b) / 2), on(b))


def _turned(piece, a):
    c, s = cos(a), sin(a)
    return tuple((c * x - s * y, s * x + c * y) for x, y in piece)


def _flipped(pieces):
    """the same on the other side of the X axis, the other way round"""
    return [tuple((x, -y) for x, y in reversed(p)) for p in reversed(pieces)]


def _joined(pieces) -> list:
    """pieces one after the other as drawn_face() of mill.py takes them"""
    out = [pieces[0][0]]
    for p in pieces:
        if hypot(p[-1][0] - p[0][0], p[-1][1] - p[0][1]) < 1e-7:
            continue
        out.append((*p[1], *p[2]) if len(p) == 3 else p[1])
    if hypot(out[-1][-2] - out[0][0], out[-1][-1] - out[0][1]) < 1e-6:
        out[-1] = (*out[-1][:-2], *out[0])          # (it ends where it begins, to the last digit)
    return out


def points_of(outline, step: float = 0.05) -> list:
    """an outline as points on it, at most this far apart"""
    out, at = [], outline[0]
    for p in outline[1:]:
        to = p[-2:]
        mid = _middle(at, p[:2], to) if len(p) == 4 else None
        if mid:
            c, r = mid
            a, m, b = (atan2(q[1] - c[1], q[0] - c[0]) for q in (at, p[:2], to))
            sweep = (b - a) % (2 * pi)
            if (m - a) % (2 * pi) > sweep:
                sweep -= 2 * pi
            n = max(1, math.ceil(abs(sweep) * r / step))
            out += [(c[0] + r * cos(a + sweep * i / n), c[1] + r * sin(a + sweep * i / n)) for i in range(n)]
        else:
            n = max(1, math.ceil(hypot(to[0] - at[0], to[1] - at[1]) / step))
            out += [(at[0] + (to[0] - at[0]) * i / n, at[1] + (to[1] - at[1]) * i / n) for i in range(n)]
        at = to
    return out


# ------------------------------------------------------------------ the size of teeth, the pressure angle, end mills
def module_of(size, own=None) -> float:
    """'8 DP', 'module 2' or 'own' (own: the module) in mm"""
    s = str(size).strip()
    if s == "own":
        _need(own and 0.1 < float(own) < 40, "a module from 0.2 to 25", "own_module")
        return float(own)
    n = float(s.replace("DP", "").replace("module", "").strip())
    return IN / n if "DP" in s else n


def _mill_mm(cutter) -> float | None:
    """an end mill by its name in the list, in mm; None: the biggest that fits"""
    s = str(cutter).strip()
    d = dict(MILLS).get(s)
    if d is None and s[:1].isdigit():
        a, _, b = s.partition("/")
        d = float(a) / float(b) * IN if b else float(a) * IN
    return d


class Teeth:
    """Teeth of an involute gear outside (inside=False) or in a ring. All in mm.
    m module, z teeth, a pressure angle in degrees, x profile shift (None: as much as keeps the root whole), thin: how much thinner a tooth is for the backlash,
    mill: the diameter of the end mill (0: the root as a hob leaves it), deep: how deep it is at least, over the module"""

    def __init__(self, z: int, m: float, a: float = 20, x: float | None = None, thin: float = 0.0, mill: float = 0.0, inside: bool = False, less: float = 0.0, short: float = 0.0, deep: float = 1.25):
        self.z, self.m, self.angle, self.thin, self.mill, self.inside, self.less = z, m, radians(a), thin, mill, inside, less
        al = self.angle
        self.r, self.rb = z * m / 2, z * m / 2 * cos(al)
        self.hob = 0.0 if inside else min(0.38, (deep - 1) / (1 - sin(al))) * m          # the rack's rounded tip, ISO 53
        self.x = 0.0 if x is None else x
        if inside:
            self._ring(deep)
            return
        self._rack(deep)
        if x is None:
            for _ in range(30):                          # (the rack's tip changes with the shift)
                want = max(0.0, (self.hf * m - self.rho * (1 - sin(al)) - self.r * sin(al) ** 2) / m)
                if abs(want - self.x) < 1e-9:
                    break
                self.x = want
                self._rack(deep)
            self.x = math.ceil(self.x * 1000 - 1e-6) / 1000
            self._rack(deep)
        self.s = m * (pi / 2 + 2 * self.x * tan(al)) - thin
        self.ra = self.r + m * (1 + self.x - short) - less
        # a tooth keeps some width at its tip: 0.2 modules
        while self.ra > self.r and 2 * self.ra * self.half(self.ra) < 0.2 * m:
            self.ra -= 0.01 * m
        self.rf = self.r + self.x * m - self.hf * m

    # ---- the rack that cuts it: how deep, how round its tip. Its tip is as round as leaves room for the end mill in the root
    def _rack(self, deep):
        m, al, r = self.m, self.angle, self.r
        wide = (pi * m - (m * (pi / 2 + 2 * self.x * tan(al)) - self.thin)) / 2          # half of the rack's tooth, at the gear's pitch line
        want = roomy(self.mill) / 2

        def at(rho):
            hf = max(deep, 1 + (rho * (1 - sin(al))) / m + (0.01 if self.mill else 0))
            b = hf * m - self.x * m - rho
            return hf, b, wide - b * tan(al) - rho / cos(al)
        if self.mill:
            lo, hi = 0.0, want
            for _ in range(50):
                rho = (lo + hi) / 2
                b = at(rho)[1]
                lo, hi = (rho, hi) if rho + b * b / (r + b) < want else (lo, rho)
            rho = max(hi, min(self.hob, want))
        else:
            rho = self.hob
        self.rho = rho
        self.hf, self.b, self.c = at(rho)
        self.fits = self.c >= -1e-9 and self.b >= 0
        if not self.mill and self.c < 0:                 # (a hob whose tip is one round, then)
            self.rho = max(0.0, (wide - (deep - self.x) * m * tan(al)) / ((1 - sin(al)) / cos(al)))
            self.hf, self.b, self.c = at(self.rho)
            self.fits = True

    def _ring(self, deep):
        m, al = self.m, self.angle
        self.rho = roomy(self.mill) / 2 if self.mill else 0.25 * m
        self.s = m * (pi / 2 - 2 * self.x * tan(al)) - self.thin          # the ring's own tooth
        self.space = pi * m - self.s
        self.ra = max(self.r - m * (1 - self.x) + self.less, self.rb + 1e-6)
        self.hf = deep
        for _ in range(80):                              # deeper, until the round part begins where the mate's tips no longer come
            self.rf = self.r + m * (self.hf + self.x)
            at = self.rf - self.rho
            if at <= 0:                                  # (an end mill as big as the whole ring)
                self.c = -1.0
                break
            self.c = (self.space / 2 / self.r + inv(al) - inv(acos(min(1, self.rb / at))) - self.rho / self.rb) * at
            if self.c < 0 or sqrt((sqrt(max(0.0, at ** 2 - self.rb ** 2)) + self.rho) ** 2 + self.rb ** 2) >= self.r + m * (1 + self.x):
                break
            self.hf += 0.01
        self.fits = self.c >= -1e-9
        self.b = 0.0

    # ---- flanks
    def _flanks(self, a, b):
        """the flank from one radius to another in arcs, by the angle that the involute has been unrolled by: near its beginning it bends the most"""
        u = lambda R: sqrt(max(0.0, (R / self.rb) ** 2 - 1))          # noqa: E731
        return as_arcs(lambda t: self._flank(self.rb * sqrt(1 + t * t)), max(u(a), 1e-6), u(b))

    def half(self, R) -> float:
        """half of a tooth's angle at this radius (a ring's: half of the space between two)"""
        s = self.space if self.inside else self.s
        return s / 2 / self.r + inv(self.angle) - inv(acos(min(1.0, self.rb / R)))

    def _flank(self, R):
        """the flank beside the space round the X axis, above it"""
        t = self.half(R) if self.inside else pi / self.z - self.half(R)
        return (R * cos(t), R * sin(t))

    def _root(self, t):
        """the curve of the rack's rounded tip: t 0 at the bottom, b / tan(angle) where the flank begins"""
        r, n, turn = self.r, hypot(self.b, t), (t - self.c) / self.r
        x, y = r - self.b - self.rho * self.b / n, t + self.rho * t / n
        c, s = cos(turn), sin(turn)
        return (c * x + s * y, c * y - s * x)

    def gap(self) -> list:
        """half a space between two teeth, above the X axis, from the bottom to the middle of the next tip, as pieces"""
        z, out = self.z, []
        if self.inside:
            at = self.rf - self.rho
            t = self.c / at
            on = sqrt((sqrt(at ** 2 - self.rb ** 2) + self.rho) ** 2 + self.rb ** 2)          # where the round part meets the flank
            c, p = (at * cos(t), at * sin(t)), self._flank(on)
            self.start = on
            if t > 1e-9:
                out.append(_round((0, 0), self.rf, 0, t))
            out.append(_round(c, self.rho, t, atan2(p[1] - c[1], p[0] - c[0])))
            out[-1] = (*out[-1][:2], p)
            out += self._flanks(on, self.ra)
            out.append(_round((0, 0), self.ra, atan2(*reversed(out[-1][2])), pi / z))
            return out
        end = self.b / tan(self.angle)
        # where flank and root meet: the end of the rack's straight side, or where they cross when the root is undercut
        low = tan(self.angle) - (self.b + self.rho * sin(self.angle)) / (self.r * sin(self.angle) * cos(self.angle))
        self.undercut = low < 1e-9
        if self.undercut:
            def off(t):
                p = self._root(t)
                R = hypot(*p)
                return (atan2(p[1], p[0]) - (pi / z - self.half(R))) if R > self.rb else -1.0
            # (the root's curve goes into the tooth and comes out of it again further up: there the flank begins)
            lo, hi = end, end
            for i in range(399, 0, -1):
                if off(end * i / 400) > 0:
                    lo, hi = end * i / 400, end * (i + 1) / 400
                    break
            for _ in range(60):
                t = (lo + hi) / 2
                lo, hi = (t, hi) if off(t) > 0 else (lo, t)
            end = hi
            self.start = hypot(*self._root(end))
        else:
            self.start = self.rb * sqrt(1 + low * low)
        if self.c > 1e-9:
            out.append(_round((0, 0), self.rf, 0, self.c / self.r))
        if self.b > 1e-9:
            out += as_arcs(self._root, 1e-9 * self.m, end)
        tip = self._flank(self.ra)
        out += self._flanks(self.start, self.ra)
        out[-1] = (*out[-1][:2], tip)
        out.append(_round((0, 0), self.ra, atan2(tip[1], tip[0]), pi / z))
        for a, b in zip(range(len(out)), range(1, len(out))):          # (the pieces hang together to the last digit)
            out[b] = (out[a][-1], *out[b][1:])
        return out

    def outline(self, bevel: float = 0.0) -> list:
        """all round, as drawn_face() takes it, with a space on the X axis. bevel: the corners at the tips, off by so much"""
        half = self.gap()
        if bevel:
            half = self._bevelled(half, bevel)
        one = _flipped(half) + half
        return _joined([_turned(p, 2 * pi * i / self.z) for i in range(self.z) for p in one])

    def bevel_room(self) -> float:
        """how big a bevel at the tips' corners can be: between the two of a tooth a flat of 0.1 modules stays, or they would run into one another"""
        return max(0.0, min(0.25 * self.m, self.ra * self.half(self.ra) - 0.05 * self.m))

    def _bevelled(self, half, by):
        R = self.ra + by if self.inside else self.ra - by
        a = self._flank(R)
        t = atan2(*reversed(self._flank(self.ra))) + by / self.ra
        keep = [p for p in half[:-1] if (min if self.inside else max)(hypot(*p[0]), hypot(*p[-1])) * (-1 if self.inside else 1) < R * (-1 if self.inside else 1)]
        on = hypot(*keep[-1][-1]) if keep else self.start
        b = (self.ra * cos(t), self.ra * sin(t))
        return keep + self._flanks(on, R) + [(a, b), _round((0, 0), self.ra, t, pi / self.z)]

    # ---- what a shop measures
    def over_pins(self, pin: float) -> float:
        """over two pins (balls) in opposite spaces, or as opposite as they go; between them in a ring"""
        z, al = self.z, self.angle
        d = 2 * self.r
        if self.inside:
            f = uninv(self.space / d + inv(al) - pin / (d * cos(al)))
            return self.rb * 2 / cos(f) * (1 if z % 2 == 0 else cos(pi / 2 / z)) - pin
        f = uninv(self.s / d + inv(al) + pin / (d * cos(al)) - pi / z)
        return self.rb * 2 / cos(f) * (1 if z % 2 == 0 else cos(pi / 2 / z)) + pin

    def pin(self, metric: bool) -> float:
        """a pin that touches the flanks near the pitch circle and stands out: 1.728 / P is the usual one, else the next whole or half mm"""
        if not metric:
            return round(1.728 * self.m / IN, 4) * IN if not self.inside else round(1.68 * self.m / IN, 4) * IN
        return max(0.5, round(1.7 * self.m * 2) / 2) if self.m >= 0.5 else round(1.7 * self.m, 1)

    def pins_fit(self, pin: float) -> bool:
        """it lies on both flanks, not in the root or on the tips, and stands out"""
        try:
            self.over_pins(pin)
        except (ValueError, ZeroDivisionError):
            return False
        d, al = 2 * self.r, self.angle
        if self.inside:
            f = uninv(self.space / d + inv(al) - pin / (d * cos(al)))
            touch, inner = hypot(self.rb, self.rb * tan(f) + pin / 2), self.rb / cos(f) - pin / 2
            return self.ra < touch < getattr(self, "start", self.rf) and inner < self.ra and self.rb / cos(f) + pin / 2 < self.rf
        f = uninv(self.s / d + inv(al) + pin / (d * cos(al)) - pi / self.z)
        touch, outer = hypot(self.rb, self.rb * tan(f) - pin / 2), self.rb / cos(f) + pin / 2
        return getattr(self, "start", self.rb) < touch < self.ra and outer > self.ra and self.rb / cos(f) - pin / 2 > self.rf

    def span(self) -> tuple[int, float] | None:
        """(over how many teeth, how much): what a disc micrometer or a caliper says that touches near the pitch circle"""
        al, best = self.angle, None
        for k in range(2, max(3, self.z // 2 + 1)):
            w = cos(al) * ((k - 1) * pi * self.m + self.s + 2 * self.r * inv(al))
            touch = hypot(self.rb, w / 2)
            if max(getattr(self, "start", self.rb), self.rb) + 0.05 * self.m < touch < self.ra - 0.1 * self.m and (best is None or abs(touch - self.r - (self.x + 0.2) * self.m) < best[0]):          # (a little over the pitch circle, as the tables have it)
                best = (abs(touch - self.r - (self.x + 0.2) * self.m), k, w)
        return best and best[1:]


def biggest_mill(make, some=None) -> tuple[str, float] | None:
    """the biggest end mill of the list that goes through the spaces: make(mill in mm) -> Teeth"""
    for name, d in sorted(some or MILLS, key=lambda q: -q[1]):
        if make(d).fits:
            return name, d
    return None


# ------------------------------------------------------------------ two that run together
def centre_distance(one: Teeth, two: Teeth) -> tuple[float, float]:
    """(how far apart their middles are, the angle they then run at). What both are thinner makes the backlash: it does not count here"""
    al, out = one.angle, -1 if two.inside else 1
    v = inv(al) + 2 * tan(al) * (one.x + out * two.x) / (one.z + out * two.z) * 1.0
    run = uninv(v)
    return abs(one.z + out * two.z) * one.m / 2 * cos(al) / cos(run), run


def contact_ratio(one: Teeth, two: Teeth) -> float:
    a, run = centre_distance(one, two)
    la, lb = sqrt(max(0, one.ra ** 2 - one.rb ** 2)), sqrt(max(0, two.ra ** 2 - two.rb ** 2))
    path = la - lb + a * sin(run) if two.inside else la + lb - a * sin(run)
    return path / (pi * one.m * cos(one.angle))


def reach_of(one: Teeth, two: Teeth) -> float:
    """the radius on `one` where the tips of `two` last touch it: its round root has to begin beyond that"""
    a, run = centre_distance(two, one) if one.inside else centre_distance(one, two)
    if one.inside:
        return hypot(one.rb, a * sin(run) + sqrt(two.ra ** 2 - two.rb ** 2))
    lb = sqrt(max(0, two.ra ** 2 - two.rb ** 2))
    return hypot(one.rb, lb - a * sin(run)) if two.inside else hypot(one.rb, max(0.0, a * sin(run) - lb))


def clear_tips(one: Teeth, ring: Teeth) -> None:
    """The tips of a ring's teeth are taken off until they pass the root of the gear that runs in it: they come nearer to its round part than a rack does"""
    a, _run = centre_distance(one, ring)
    q = sorted((hypot(*p), atan2(p[1], p[0])) for p in points_of(_joined(one.gap()), 0.02 * one.m))
    room = 0.8 * one.thin * cos(one.angle)

    def free():
        half, i = ring.half(ring.ra), 0
        for i in range(-160, 161):
            t = 2.2 * pi / ring.z * i / 80
            x, y = ring.ra * cos(half + t) - a, ring.ra * sin(half + t)
            R, turn = hypot(x, y), t * ring.z / one.z
            if R >= one.ra or R <= one.rf:
                if R <= one.rf:
                    return False
                continue
            off = abs((atan2(y, x) - turn) % (2 * pi / one.z) - pi / one.z)          # from the middle of a space
            j = next((n for n, (r, _) in enumerate(q) if r >= R), len(q) - 1)
            r0, t0 = q[max(0, j - 1)]
            r1, t1 = q[j]
            wide = t0 + (t1 - t0) * ((R - r0) / (r1 - r0) if r1 > r0 else 1)
            if (wide - off) * R < room:
                return False
        return True
    for _ in range(80):
        if free():
            break
        ring.ra += 0.01 * one.m


# ------------------------------------------------------------------ a rack
def rack_outline(n: int, m: float, a: float, thin: float, mill: float, high: float) -> tuple[list, dict]:
    """n teeth along X, the pitch line at Y 0, their tips up, high from the back to the tips. The ends are cut in the middle of a space"""
    al, p = radians(a), pi * m
    rho = roomy(mill) / 2 if mill else min(0.38, 0.25 / (1 - sin(al))) * m
    hf = max(1.25, 1 + rho * (1 - sin(al)) / m + (0.01 if mill else 0)) * m
    s = p / 2 - thin
    foot = s / 2 + hf * tan(al)
    # the round part in the root: its middle, and where it goes into the flank
    cx = s / 2 + (hf - rho) * tan(al) + rho / cos(al)
    c = p / 2 - cx                                       # half of the flat at the bottom
    pieces, back = [], m - high
    x0 = -n * p / 2
    for i in range(n):
        mid = x0 + (i + 0.5) * p
        left = [((mid - p / 2, -hf), (mid - cx, -hf))] if c > 1e-9 else []
        fl = (mid - cx + rho * cos(al), -hf + rho - rho * sin(al))
        left.append(_round((mid - cx, -hf + rho), rho, -pi / 2, -al))
        left[-1] = (*left[-1][:2], fl)
        tip = s / 2 - m * tan(al)
        left.append((fl, (mid - tip, m)))
        right = [tuple((2 * mid - x, y) for x, y in reversed(q)) for q in reversed(left)]
        pieces += left + [((mid - tip, m), (mid + tip, m))] + right
    pieces += [((x0 + n * p, -hf), (x0 + n * p, back)), ((x0 + n * p, back), (x0, back)), ((x0, back), (x0, -hf))]
    return _joined(pieces), {"rho": rho, "hf": hf, "s": s, "fits": c >= -1e-9, "foot": foot, "p": p}


# ------------------------------------------------------------------ clock gears, BS 978 part 2
def clock_factor(wheel: int, pinion: int) -> float:
    """how high the teeth of a wheel are that drives this pinion, over the module, before the 5 % that are left off: the epicycloid of a circle half as big as the pinion's"""
    k, b, t = 1 + 2 * wheel / pinion, 0.0, 1.0
    for _ in range(200):
        t = pi / pinion + 2 * wheel / pinion * b
        b = math.atan(sin(t) / (k - cos(t)))
    return pinion / 4 * (1 - k + sqrt(1 + k * k - 2 * k * cos(t)))


LEAVES = {"A": ((0.525, 0.525), (0.625, 0.625)), "B": ((0.670, 0.700), (0.805, 0.840)), "C": ((0.855, 1.050), (1.050, 1.250))}          # up to 10 leaves, from 11: height, radius


class Clock:
    """a clock wheel, or the pinion that it drives: flanks to the middle, tips of two arcs. mm"""

    def __init__(self, z: int, m: float, mate: int, pinion: bool, mill: float, thin: float = 0.0):
        self.z, self.m, self.r = z, m, z * m / 2
        if pinion:
            form = "C" if z < 8 else "B" if z < 10 else "A"
            high, round_ = LEAVES[form][z > 10]
            thick, deep = (1.05 if z <= 10 else 1.25), 0.95 * clock_factor(mate, z) + 0.4
            self.form = form
        else:
            f = clock_factor(z, mate)
            high, round_, thick, deep = 0.95 * f, 1.4 * f, pi / 2, pi / 2
        self.s = thick * m - thin
        self.high, self.round = high * m, round_ * m
        self.ra, self.rf = self.r + self.high, self.r - deep * m
        self.rho = roomy(mill) / 2
        self.half = self.s / 2 / self.r                    # half of a tooth's angle, down to the root
        # the root: round where the end mill goes round
        at = self.rf + self.rho
        self.c = at * sin(pi / z - self.half) - self.rho          # what is left between the corner's middle and the middle of the space, about
        self.fits = self.rf > 0 and self.c >= -1e-9

    def outline(self) -> list:
        z, h = self.z, self.half
        # a tooth round the X axis: its flank at +h, the arc from (r, h) to (ra, 0) with its own radius
        p, q, R = (self.r * cos(h), self.r * sin(h)), (self.ra, 0.0), self.round
        d = hypot(p[0] - q[0], p[1] - q[1])
        _need(R > d / 2, "there is no such tip", "teeth")
        mx, my, k = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, sqrt(R * R - d * d / 4) / d
        c = min(((mx + s * k * (p[1] - q[1]), my - s * k * (p[0] - q[0])) for s in (1, -1)), key=lambda v: v[0])          # (its middle is on the gear's side)
        tip = _round(c, R, 0, 0)
        a, b = atan2(q[1] - c[1], q[0] - c[0]), atan2(p[1] - c[1], p[0] - c[0])
        tip = (q, _round(c, R, a, b)[1], p)
        # the flank goes to the gear's middle; in the corner the end mill's radius: its middle is rho beside the flank and rho over the root
        at = self.rf + self.rho
        t = h + asin(min(1.0, self.rho / at))
        t = min(t, pi / z)
        foot = sqrt(max(0.0, at * at - self.rho ** 2))
        cc, on = (at * cos(t), at * sin(t)), (foot * cos(h), foot * sin(h))
        low = (self.rf * cos(t), self.rf * sin(t))
        a, b = atan2(on[1] - cc[1], on[0] - cc[0]), atan2(low[1] - cc[1], low[0] - cc[0])
        b += 2 * pi * round((a - b) / (2 * pi))
        upper = [tip, (p, on), (on, _round(cc, self.rho, a, b)[1], low)]
        if pi / z - t > 1e-9:
            upper.append(_round((0, 0), self.rf, t, pi / z))
        one = _flipped(upper) + upper
        return _joined([_turned(q1, 2 * pi * i / z) for i in range(z) for q1 in one])


# ------------------------------------------------------------------ pulleys for toothed belts. mm
# pitch, less: how much the outside is smaller than the pitch circle, least: teeth, flange: how high it stands over the teeth, more: the pulley is so much wider than its belt,
# widths of belts, from: where the numbers come from; sure False: the groove is as nearly right as public numbers get
#   groove straight: (up to so many teeth, width at the bottom, depth, half of the angle, corner at the tip, the belt's tooth (width at its foot, height))
#   groove round: (radius at the bottom, depth, width at the outside, corner at the tip)
BELTS = {
    "GT2 2 mm": dict(pitch=2, less=0.508, least=12, flange=1.5, more=1.0, widths=(6, 9, 15), round=(0.555, 0.75, 1.41, 0.15), sure=False),
    "HTD 3M": dict(pitch=3, less=0.762, least=10, flange=2.5, more=1.3, widths=(9, 15), round=(0.91, 1.28, 1.90, 0.30), sure=True),
    "HTD 5M": dict(pitch=5, less=1.144, least=14, flange=3.8, more=1.5, widths=(9, 15, 25), round=(1.56, 2.16, 3.25, 0.50), sure=True),
    "HTD 8M": dict(pitch=8, less=1.372, least=22, flange=5.0, more=2.0, widths=(20, 30, 50), round=(2.57, 3.54, 5.35, 0.81), sure=True),
    "T5": dict(pitch=5, less=0.84, least=10, flange=2.5, more=1.5, widths=(10, 16, 25), straight=[(20, 1.8, 1.25, 25, 0.6), (999, 1.5, 1.95, 25, 0.6)], belt=(2.65, 1.2), sure=True),
    "T10": dict(pitch=10, less=1.86, least=12, flange=3.5, more=2.0, widths=(16, 25, 32), straight=[(20, 3.6, 2.6, 25, 0.8), (999, 3.4, 3.4, 25, 0.8)], belt=(5.3, 2.5), sure=True),
    "XL": dict(pitch=5.08, less=0.508, least=10, flange=2.0, more=0.9, widths=(6.35, 7.94, 9.53), straight=[(999, 1.32, 1.65, 25, 0.64)], belt=(2.57, 1.27), sure=True),
    "L": dict(pitch=9.525, less=0.762, least=10, flange=2.4, more=1.3, widths=(12.7, 19.05, 25.4), straight=[(999, 3.05, 2.67, 20, 1.17)], belt=(4.65, 1.91), sure=True),
}


class Pulley:
    """the toothed rim of a pulley. mm"""

    def __init__(self, z: int, belt: str, mill: float = 0.0):
        b = BELTS[belt]
        self.z, self.belt, self.p, self.mill = z, b, b["pitch"], mill
        self.r = z * self.p / 2 / pi
        self.ra = self.r - b["less"] / 2
        if "round" in b:
            self.rho, self.deep, self.wide, self.tip = b["round"]
            self.fits = roomy(mill) / 2 <= self.rho + 1e-6
        else:
            _, self.bottom, self.deep, self.lean, self.tip = next(q for q in b["straight"] if z <= q[0])
            al = radians(self.lean)
            self.wide = self.bottom + 2 * self.deep * tan(al)
            # the end mill's corner instead of the standard's: as long as it goes to the bottom, and the belt's tooth stays free of it
            most = self.bottom / 2 / tan((pi / 2 - al) / 2)          # one round from flank to flank
            self.rho = max(roomy(mill) / 2, 0.05)
            foot, high = b["belt"]
            half = foot / 2 - high * tan(al)                         # half of the belt's tooth at its tip
            cx, cy = self.bottom / 2 - self.rho * tan((pi / 2 - al) / 2), self.rho          # the corner's middle, from the middle of the bottom
            up = self.deep - high                                    # the belt's tip stands so far over the bottom
            self.free = self.rho - hypot(max(0.0, half - cx), max(0.0, cy - up)) if cy > up else 9.0
            self.fits = self.rho <= most + 1e-9 and self.free > 0
        self.rf = self.ra - self.deep

    def outline(self) -> list:
        z, ra = self.z, self.ra
        # a groove round the X axis, above it: the bottom, its flank (a straight line that leans by g), the corner at the tip
        if "round" in self.belt:
            d, w = self.deep - self.rho, self.wide / 2
            lo, hi = 0.0, 0.6                                        # the flank touches the bottom's arc and meets the outside at the groove's width
            top = sqrt(ra * ra - w * w)
            cx = ra - self.deep + self.rho
            for _ in range(60):
                g = (lo + hi) / 2
                far = w * cos(g) - (top - cx) * sin(g)
                lo, hi = (g, hi) if far > self.rho else (lo, g)
            c, r0 = (cx, 0.0), self.rho
            first = (c[0] - r0 * sin(g), c[1] + r0 * cos(g))
            pieces = [_round(c, r0, pi, pi / 2 + g)]
            del d
        else:
            g, r0 = radians(self.lean), self.rho
            cy = self.bottom / 2 - r0 * tan((pi / 2 - g) / 2)
            c = (self.rf + r0, cy)
            first = (c[0] - r0 * sin(g), c[1] + r0 * cos(g))
            pieces = [((self.rf, 0.0), (self.rf, cy))] if cy > 1e-9 else []
            pieces.append(_round(c, r0, pi, pi / 2 + g))
        pieces[-1] = (*pieces[-1][:2], first)
        # the corner at the tip: rounded, its middle rt under the outside and rt beside the flank
        rt, way = self.tip, (cos(g), sin(g))
        n = (-sin(g), cos(g))                                        # from the flank into the metal
        R = ra - rt
        q = (first[0] + rt * n[0], first[1] + rt * n[1])
        k = q[0] * way[0] + q[1] * way[1]
        s = -k + sqrt(k * k - (q[0] ** 2 + q[1] ** 2 - R * R))
        m = (q[0] + s * way[0], q[1] + s * way[1])
        a = (m[0] - rt * n[0], m[1] - rt * n[1])
        t = atan2(m[1], m[0])
        _need(t < pi / z, "the teeth would have no width left at their tips", "teeth")
        pieces += [(first, a), _round(m, rt, g - pi / 2, t), _round((0, 0), ra, t, pi / z)]
        pieces[-2] = (a, *pieces[-2][1:])
        one = _flipped(pieces) + pieces
        return _joined([_turned(p, 2 * pi * i / z) for i in range(z) for p in one])


# ------------------------------------------------------------------ bodies: from here on in the script's unit, with build123d
def _k() -> float:
    """one mm in the script's numbers"""
    import mill
    return mill._inch() / IN  # noqa: SLF001


def _long_arcs(outline) -> list:
    """The same outline, with pieces of one circle or one straight line that follow each other as one: at each tip and in each space two halves meet. The kernel puts them together, too, once there
    is a body, but in the browser that takes it a minute with 60 teeth, and four times as long with twice as many"""
    at, all1 = tuple(outline[0]), []
    for p in outline[1:]:
        all1.append((at, tuple(p[:2]) if len(p) == 4 else None, tuple(p[-2:])))
        at = tuple(p[-2:])

    def one(a, b):
        u, v = (a[2][0] - a[0][0], a[2][1] - a[0][1]), (b[2][0] - b[0][0], b[2][1] - b[0][1])
        if not a[1] and not b[1]:
            return (a[0], None, b[2]) if u[0] * v[0] + u[1] * v[1] > 0 and abs(u[0] * v[1] - u[1] * v[0]) < 1e-10 * hypot(*u) * hypot(*v) else None
        c = _middle(a[0], a[2], b[2]) if a[1] and b[1] else None
        # (on one circle: the middles of both lie on it as well, to a millionth of a thousandth)
        if not c or any(abs(hypot(q[0] - c[0][0], q[1] - c[0][1]) - c[1]) > 1e-9 for q in (a[1], b[1])):
            return None
        on = [atan2(q[1] - c[0][1], q[0] - c[0][0]) for q in (a[0], a[1], a[2], b[1], b[2])]
        turn = [remainder(q - w, 2 * pi) for w, q in zip(on, on[1:])]
        return (a[0], a[2], b[2]) if abs(sum(turn)) < 3 and (min(turn) > 0 or max(turn) < 0) else None
    out = []
    for q in all1:
        both = out and one(out[-1], q)
        if both:
            out[-1] = both
        else:
            out.append(q)
    both = len(out) > 3 and one(out[-1], out[0])
    if both:
        out = [both, *out[1:-1]]
    return [out[0][0], *[(*over, *to) if over else to for _a, over, to in out]]


def _face(outline, z=0):
    """an outline as a face. z: how many teeth it has all round: half of one further, so that there is one on the X axis and the outside is as wide as it measures"""
    import mill
    k, c, s = _k(), cos(pi / z) if z else 1.0, sin(pi / z) if z else 0.0
    return mill.drawn_face([tuple(v for i in range(0, len(p), 2) for v in ((c * p[i] - s * p[i + 1]) * k, (s * p[i] + c * p[i + 1]) * k)) for p in _long_arcs(outline)])


def _says(v: float, mm: bool) -> str:
    """a length in mm in the unit somebody typed it in"""
    return f"{v:.4g} mm" if mm else f"{v / IN:.3f} in"


def _check(what: str, v: float, off: tuple | None = None) -> None:
    """a size to measure, for the setup sheet and the drawing. v, off: mm"""
    import mill
    k = _k()
    mill.size_to_check(what, v * k, None if off is None else (off[0] * k, off[1] * k))


def _teeth(way, lo, hi) -> None:
    """where the teeth are, for the drawing: r round the middle or y, mm"""
    import mill
    mill._s.teeth = {way: [lo * _k(), hi * _k()]}  # noqa: SLF001


def _wheel(face, wide, root, *, ring=0.0, typed_in="inch", bore=0, bore_fit="as it comes", keyway="none", screws="none", hub="none", hub_wide=0, hub_long=0, web="none", holes="none", hole_count=5, hole_wide=0, hole_circle=0):
    """The body of a wheel round its teeth: its hub, bore, keyway, set screws, a thinner web, holes. face: the teeth from above; wide, root: mm. The top of it lies at Z0, the hub up.
    What is typed (bore and so on) is in typed_in; what does not go together is said at its field"""
    from build123d import Align, Axis, Circle, Cylinder, PolarLocations, Pos, Rectangle, extrude, fillet
    import mill
    k, mm = _k(), typed_in == "mm"
    one = Unit(1 if mm else IN)
    said = lambda v: _says(v, mm)          # noqa: E731
    top = (Align.CENTER, Align.CENTER, Align.MAX)
    D = (bore or 0) * one
    _need(D >= 0, "type how wide it is, or 0 for none", "bore")
    wall = max(1.5, D / 8)                              # what stays round the bore, at least
    _need(not D or D / 2 + wall <= root + 1e-6, f"too big for these teeth: at most about {said(max(0.0, 8 / 5 * root if root > 7.5 else 2 * (root - 1.5)))}", "bore")
    # what is usual goes by the bore, or by how wide the teeth are: 20 mm or 3/4 in, whichever unit it is typed in
    metric = made_in(D or wide, "mm") == "mm"
    keys, row, _one = key_for(bore if D else 1, typed_in)
    row, of = row if D else None, 1.0 if keys is KEYS_MM else IN
    KW = KD = 0.0
    if D and keyway == "usual":
        _need(row, f"there is no usual keyway for so wide a bore: up to {said(keys[-1][0] * of)}", "bore")
        least = 6 if keys is KEYS_MM else 0.3125 * IN
        _need(D >= least - 1e-6, f"there is no usual keyway for so small a bore: from {f'{least:.4g} mm' if mm else f'{least / IN:.4g} in'}. Choose none", "bore")
        KW, KD = row[1] * of, row[2] * of
    inside = D + 2 * KD
    _need(not D or inside / 2 + wall <= root + 1e-6, f"too big for these teeth: at most about {said(max(0.0, 2 * (root - wall - KD)))}{' with this keyway' if KD else ''}", "bore")
    HD = HL = 0.0
    if hub != "none":
        if hub == "own":
            HD, HL = hub_wide * one, hub_long * one
            _need(HD >= inside + 2 * wall - 1e-6, f"no wall is left round the bore: at least {said(inside + 2 * wall)}", "hub_wide")
            _need(HD <= 2 * root + 1e-6, f"it would cover the teeth: at most {said(2 * root)}", "hub_wide")
            _need(HL > wide + 0.5, f"the teeth alone are {said(wide)} wide: more than that, or choose no hub", "hub_long")
        else:
            step = 2.0 if metric else IN / 8
            HD = min(math.ceil(max(1.6 * D, inside + 2 * wall + 1) / step - 1e-6) * step, 2 * root - 1)
            HL = math.ceil((wide + max(0.5 * D, 6)) / step - 1e-6) * step
            _need(HD >= inside + 2 * wall - 1e-6, "no room for a hub between the bore and the teeth: choose none", "hub")
    high = HL - wide if HD else 0.0
    part = Pos(0, 0, -high * k) * extrude(face, -wide * k)
    if HD:
        part += Cylinder(HD / 2 * k, (high + wide / 2) * k, align=top)
    # a thinner web between the rim and the hub: a pocket from the top
    inner = max(HD / 2, inside / 2 + wall)
    rim = root - max(1.2 * ring, 2.0)
    if web == "thinner":
        w = 0.35 * wide
        _need(rim - inner > 6, "there is no room for it between the teeth and the hub: choose none", "web")
        flat1 = Circle(rim * k) - Circle(inner * k)
        part -= Pos(0, 0, -high * k) * extrude(flat1, -w * k)
    free = rim - inner
    if holes != "none":
        if holes == "usual":
            HN = 6 if root > 60 else 5
            HC = rim + inner
            HW = min(0.6 * free, 0.75 * HC * sin(pi / HN))
            step = 1.0 if metric else IN / 16
            HW = math.floor(HW / step + 1e-6) * step
            _need(HW >= 3, "there is no room for them between the teeth and the hub: choose none", "holes")
        else:
            HN, HW, HC = int(hole_count), hole_wide * one, hole_circle * one
            _need(HN == hole_count and 1 <= HN <= 36, "a whole number from 1 to 36", "hole_count")
            _need(HW > 0, "type how wide they are", "hole_wide")
            _need((HC + HW) / 2 <= root - 1 + 1e-6, f"the holes run into the teeth: at most {said(2 * root - 2 - HW)} for this hole", "hole_circle")
            _need((HC - HW) / 2 >= max(HD, inside) / 2 + 1 - 1e-6, f"the holes run into the {'hub' if HD else 'bore'}: at least {said(max(HD, inside) + HW + 2)} for this hole", "hole_circle")
            _need(HN == 1 or HC * sin(pi / HN) >= HW + 1, "the holes run into one another: fewer, or smaller", "hole_count")
        part -= PolarLocations(HC / 2 * k, HN) * Cylinder(HW / 2 * k, (high + wide) * k, align=top)
    if D:
        part -= Cylinder(D / 2 * k, (high + wide) * k, align=top)
        if bore_fit != "as it comes":
            mill.hold_size("hole", D * k, bore_fit)
    if KD:
        # its corners stay as round as the cutter: file them, or round the key
        slot = Pos((D / 4 + KD / 2) * k, 0) * Rectangle((D / 2 + KD) * k, KW * k)
        slot = fillet(slot.vertices().group_by(Axis.X)[-1], min(1.63, 0.34 * KW, 0.8 * KD) * k)
        part -= extrude(slot, -(high + wide) * k)
        _check("Bore to the bottom of the keyway", D / 2 + sqrt(max(0.0, D * D / 4)) + KD)
    if screws != "none":
        _need(HD, "they need a hub", "screws")
        _need(row, "there is no usual screw for this bore", "screws")
        name, big = row[3], row[4] * of
        _need(high >= big + 2, f"the hub is too short for a {name} screw: at least {said(wide + big + 2)} long", "screws")
        for face1, x, y in [("+X", HD / 2, 0), ("+Y", 0, HD / 2)][:2 if "90" in screws else 1]:
            part -= mill.tapped_hole(name, at=(x * k, y * k, -high / 2 * k), face=face1, depth=(HD / 2 - D / 4) * k, drill_depth=(HD / 2 - D / 4) * k, tip=False)
    return part


def _cutter(cutter, make, teeth_name="cutter", wide=0.0, mm=False, small="size"):
    """(its name, its diameter in mm): the one asked for, or the biggest that goes through the spaces; else it says which would"""
    d = _mill_mm(cutter)
    if d is None:
        some = [q for q in MILLS if ("mm" in q[0]) == mm]
        got = biggest_mill(make, some)
        _need(got, f"no end mill of {some[-1][0]}{'' if mm else ' in'} or more goes through the spaces of teeth this small: take bigger teeth", small)
        return got
    name = str(cutter) if "mm" in str(cutter) else f"{cutter}"
    if not make(d).fits:
        got = biggest_mill(make)
        _need(False, "it does not go through the spaces between these teeth" + (f": {got[0]}{'' if 'mm' in got[0] else ' in'} is the biggest that does" if got else ", nor does any other: take bigger teeth"), teeth_name)
    return name, d


DEEP = 12                 # times its diameter: with a long thin neck that is about as deep as small end mills are sold


def _told(cut, wide, field="width", more=0.0) -> None:
    """which end mill the spaces are made for, for the sheet. field: where it is said when the teeth are too wide for it, more: what the teeth are wider than what is typed there"""
    import mill
    name, d = cut
    _need(wide <= DEEP * d + 1e-6, f"the end mill that goes between these teeth, {name}{'' if 'mm' in name else ' in'}, can't go so deep: at most {f'{DEEP * d - more:.3g} mm' if 'mm' in name else f'{DEEP * d / IN:.3g} in'}, or take bigger teeth", field)
    far = wide / d
    mill.say_note(f"The spaces between the teeth are made for an end mill of {name}{'' if 'mm' in name else ' in'}, which leaves nothing in their roots. It goes {far:.1f} times its diameter deep"
                  + (": it has to be a long one, and it is slow. A narrower gear or bigger teeth are easier" if far > 5 else ""))


def _whole(v, name, lo, hi) -> int:
    _need(float(v) == int(v) and lo <= v <= hi, f"a whole number from {lo} to {hi}", name)
    return int(v)


def _thin(backlash, m, one, mm=False) -> float:
    """what each of two teeth is thinner by, mm. usual: about what a maker's list has for pairs at their right distance"""
    if backlash == "usual":
        return max(0.03, 0.02 + 0.014 * m)
    _need(0 <= backlash * one <= 0.3 * m, f"from 0 to {_says(0.3 * m, mm)} for these teeth", "own_backlash")
    return float(backlash) * one / 2


def spur_gear(teeth=24, size="8 DP", own_module=2, pressure="20", width=0.5, mate=48, make="this gear", shift="by itself", own_shift=0, backlash="usual", own_backlash=0, tip=0, cutter="the biggest that fits", kept=0, typed_in="inch", **body):
    """A spur gear, or part of one, with its hub and bore. mate: the teeth of the gear it runs with; make="its mate" makes that one"""
    from build123d import Circle, Polyline, fillet, make_face
    import mill
    mm = typed_in == "mm"
    one = Unit(1 if mm else IN)
    m, a = module_of(size, own_module), float(pressure)
    z, z2 = _whole(teeth, "teeth", 6, 300), _whole(mate, "mate", 6, 600)
    wide = width * one
    _need(0.5 <= wide <= 150, "how wide the teeth are: more than 0", "width")
    _need(wide <= 25 * m, f"too wide for teeth this small: at most {_says(25 * m, mm)}", "width")
    thin = _thin("usual" if backlash == "usual" else own_backlash if backlash == "own" else 0, m, one, mm)
    x1 = None if shift == "by itself" else 0.0 if shift == "none" else float(own_shift)
    if x1 is not None:
        _need(-0.8 <= x1 <= 1.0, "from -0.8 to 1", "own_shift")
    if make == "its mate":
        z, z2, x1, x2 = z2, z, None if x1 is None else 0.0, x1
    else:
        x2 = None if x1 is None else 0.0
    small = min(z, z2)
    # (both are made for the same end mill, so that either can be made with it)
    cut = _cutter(cutter, lambda d: Teeth(z, m, a, x1, thin, d), wide=wide, mm="DP" not in str(size), small="own_module" if size == "own" else "size")
    one1, two = Teeth(z, m, a, x1, thin, cut[1]), Teeth(z2, m, a, x2, thin, 0)
    try:
        dist, run = centre_distance(one1, two)
    except ValueError:
        _need(False, "these two can't stand so near to each other: closer to 0, or more teeth", "own_shift")
    # shifted teeth stand closer than their shifts say: the tips are as much shorter, so that they keep their room over the mate's root
    short = max(0.0, (one1.x + two.x) - (dist - (one1.r + two.r)) / m)
    less = 0.0
    one1, two = Teeth(z, m, a, one1.x, thin, cut[1], less=less, short=short), Teeth(z2, m, a, two.x, thin, 0, short=short)
    half = one1.gap()
    _need(not one1.undercut or shift == "none", f"the root is undercut with this shift: from {Teeth(z, m, a, None, thin, cut[1]).x:.2f} on it is whole", "own_shift")
    two.gap()
    tip_mm = tip * one
    most = max(0.25 * m, 0.3)
    _need(0 <= tip_mm <= most, f"at most {_says(most, mm)} for these teeth", "tip")
    # few teeth, or small ones, are narrow at their tips: the bevel gets as small as they need it
    room = one1.bevel_room()
    if tip_mm > room + 1e-9:
        wide_tip = 2 * one1.ra * one1.half(one1.ra)
        mill.say_note(f"The bevel at the tips' corners is {_says(room, mm)}, not {_says(tip_mm, mm)}: these teeth are only {_says(wide_tip, mm)} wide at their tips")
        tip_mm = room
    _need(one1.start <= reach_of(one1, two) + 0.01 * m or one1.undercut, "the mate's tips would run into the root: fewer teeth on the mate, or the shift by itself", "mate")
    ratio = contact_ratio(one1, two)
    _need(ratio > 1.0, f"the teeth would let go of one another (contact ratio {ratio:.2f}): more teeth, or less shift", "teeth")
    del half
    face = _face(one1.outline(tip_mm), z)
    k = _k()
    if kept:
        n = _whole(kept, "kept", 1, z - 1)
        # the round middle grows with the bore, but not over the teeth: a bore too big for it is said below
        hub = min(max(0.35 * one1.rf, (body.get("bore") or 0) * one * 0.8 + 3), one1.rf - 0.1 * m)
        _need(n * 2 * pi / z < 1.9 * pi, "nearly all of them: type 0 for all", "kept")
        ang = [(n % 2 - 1) * pi / z - n * pi / z + 2 * pi * n / z * i / 24 for i in range(25)]
        pie = make_face(Polyline(*[(0, 0), *[(3 * one1.ra * k * cos(t), 3 * one1.ra * k * sin(t)) for t in ang], (0, 0)]))
        face = (face & pie) + Circle(hub * k)
        # (where its sides run into the round middle an end mill leaves a radius: a stout one, so that it is not the smallest that has to do it)
        inner = [v for v in face.vertices() if abs(hypot(v.X, v.Y) - hub * k) < 1e-4 * k]
        r = min(4.0, 0.4 * hub, 0.3 * (one1.rf - hub))
        while len(inner) == 2 and r > 0.05:              # (with one tooth, or nearly all of them, there is less room)
            try:
                face = fillet(inner, r * k)
                break
            except Exception:  # noqa: BLE001 (the kernel's own errors: that round does not fit)
                r /= 2
        face = face.faces()[0] if hasattr(face, "faces") else face
        _need(body.get("web", "none") == "none" and body.get("holes", "none") != "usual", "not in a part of a gear: choose none", "web" if body.get("web", "none") != "none" else "holes")
        body["hub"] = body.get("hub", "none")
        _need(body["hub"] != "usual" or 0.8 * hub > 0, "choose none", "hub")
        root = hub
    else:
        root = one1.rf
    part = _wheel(face, wide, root, ring=m, typed_in=typed_in, **body)
    _teeth("r", one1.rf, one1.ra)
    _told(cut, wide)
    if not kept or kept > z / 2 + 1:
        _check("Outside diameter", 2 * one1.ra, (-0.05, 0) if z % 2 == 0 else (-0.05, 0))
    _check("Root diameter", 2 * one1.rf)
    pin = one1.pin("DP" not in str(size))
    if not kept and one1.pins_fit(pin):
        _check(f"Over two pins of {_says(pin, 'DP' not in str(size))}{', as opposite as they go' if z % 2 else ''}", one1.over_pins(pin), (-0.05, 0))
    got = one1.span()
    if got and (not kept or got[0] < kept):
        _check(f"Span over {got[0]} teeth", got[1], (-0.02, 0))
    _check(f"Middle to middle, with {z2} teeth", dist)
    mill.say_note(f"{z} teeth, module {m:.4g} ({IN / m:.4g} DP), {a:g} degrees, pitch diameter {_says(2 * one1.r, mm)}, shift {one1.x:.3g}. With {z2} teeth{f', shift {two.x:.3g},' if two.x else ''} the middles are {_says(dist, mm) if mm else f'{dist / IN:.4f} in'} apart; "
                  f"contact ratio {ratio:.2f}, play between the teeth {_says(2 * thin, mm) if mm else f'{2 * thin / IN:.4f} in'}")
    return part


def ring_gear(teeth=60, size="8 DP", own_module=2, pressure="20", width=0.5, mate=24, outside=0, backlash="usual", own_backlash=0, cutter="the biggest that fits", hole_count=6, hole_wide=0, hole_circle=0, typed_in="inch"):
    """A ring with its teeth inside, and holes to screw it down. outside: 0 for one that leaves room for the screws. mate: the teeth of the gear that runs in it"""
    from build123d import Circle, Cylinder, PolarLocations, extrude, Align
    import mill
    mm = typed_in == "mm"
    one, k = Unit(1 if mm else IN), _k()
    m, a = module_of(size, own_module), float(pressure)
    z, z2 = _whole(teeth, "teeth", 16, 400), _whole(mate, "mate", 6, 390)
    wide = width * one
    _need(0.5 <= wide <= 25 * m, f"at most {_says(25 * m, mm)} for these teeth", "width")
    thin = _thin("usual" if backlash == "usual" else own_backlash if backlash == "own" else 0, m, one, mm)
    # its mate has the roundest root that an end mill can leave in it. A small one is shifted outwards: the ring's teeth are as much further out
    end = biggest_mill(lambda d: Teeth(z2, m, a, None, thin, d))
    two = Teeth(z2, m, a, None, thin, end[1] if end else 0)
    make = lambda d: Teeth(z, m, a, two.x, thin, d, inside=True)          # noqa: E731
    cut = _cutter(cutter, make, mm="DP" not in str(size), small="own_module" if size == "own" else "size")
    one1 = make(cut[1])
    least = {14.5: 15, 20: 12, 25: 10}.get(a, 12)
    _need(z - z2 >= least, f"too many for this ring: at most {z - least}, or their tips catch when it is put in", "mate")
    one1.gap()
    clear_tips(two, one1)
    one1.gap()
    dist, _run = centre_distance(two, one1)
    _need(one1.start >= reach_of(one1, two) - 1e-6, "the mate's tips would run into the ring's roots: a smaller end mill", "cutter")
    ratio = contact_ratio(two, one1)
    _need(ratio > 1.0, "the teeth would let go of one another: more teeth on the mate", "mate")
    HW = hole_wide * one
    HN = _whole(hole_count, "hole_count", 0, 48)
    rim = max(1.6 * m, 2.5)
    OD = outside * one if outside else 2 * one1.rf + 2 * rim + (HW + 2 * max(2.0, 0.6 * HW) if HN and HW else 2 * m)
    if not outside:
        step = 1.0 if made_in(width, typed_in) == "mm" else IN / 16
        OD = math.ceil(OD / step - 1e-6) * step
    _need(OD >= 2 * one1.rf + 2 * m, f"no ring is left round the teeth: at least {_says(2 * one1.rf + 2 * m, mm)}", "outside")
    HC = hole_circle * one if hole_circle else (OD / 2 + one1.rf)
    if HN and HW:
        _need(HC - HW >= 2 * one1.rf + 1.5, f"the holes run into the teeth: {'a circle of' if hole_circle else 'an outside of'} at least {_says((2 * one1.rf + 1.5 + HW) if hole_circle else (2 * one1.rf + 3 + 2 * HW), mm)}", "hole_circle" if hole_circle else "outside")
        _need(HC + HW <= OD - 1.5, "the holes run over the outside", "hole_circle" if hole_circle else "outside")
        _need(HN == 1 or HC * sin(pi / HN) >= HW + 1, "the holes run into one another: fewer, or smaller", "hole_count")
    part = extrude(Circle(OD / 2 * k) - _face(one1.outline(), z), -wide * k)
    if HN and HW:
        part -= PolarLocations(HC / 2 * k, HN) * Cylinder(HW / 2 * k, wide * k, align=(Align.CENTER, Align.CENTER, Align.MAX))
    _told(cut, wide)
    _teeth("r", one1.ra, one1.rf)
    _check("Inside diameter, over the tips", 2 * one1.ra)
    _check("Root diameter", 2 * one1.rf)
    pin = one1.pin("DP" not in str(size))
    if one1.pins_fit(pin):
        _check(f"Between two pins of {_says(pin, 'DP' not in str(size))}{', as opposite as they go' if z % 2 else ''}", one1.over_pins(pin), (0, 0.05))
    _check(f"Middle to middle, with {z2} teeth", dist)
    mill.say_note(f"{z} teeth inside, module {m:.4g} ({IN / m:.4g} DP), {a:g} degrees, pitch diameter {_says(2 * one1.r, mm)}. A gear of {z2} teeth{f', shift {two.x:.3g},' if two.x else ''} runs in it {_says(dist, mm) if mm else f'{dist / IN:.4f} in'} from its middle; contact ratio {ratio:.2f}")
    return part


def gear_rack(teeth=12, size="8 DP", own_module=2, pressure="20", width=0.5, high=1, backlash="usual", own_backlash=0, cutter="the biggest that fits", hole_count=2, hole_wide=0, head_wide=0, head_deep=0, typed_in="inch"):
    """A rack: teeth along X, cut from above, as wide as the plate is thick. Holes through its side to screw it on; ends that meet the next one tooth for tooth"""
    from build123d import Align, Cylinder, Pos, extrude
    import mill
    mm = typed_in == "mm"
    one, k = Unit(1 if mm else IN), _k()
    m, a = module_of(size, own_module), float(pressure)
    n, wide, H = _whole(teeth, "teeth", 2, 200), width * one, high * one
    _need(0.5 <= wide <= 25 * m, f"at most {_says(25 * m, mm)} for these teeth", "width")
    thin = _thin("usual" if backlash == "usual" else own_backlash if backlash == "own" else 0, m, one, mm)

    class Fits:
        def __init__(self, d):
            self.fits = rack_outline(2, m, a, thin, d, 9 * m)[1]["fits"]
    cut = _cutter(cutter, Fits, mm="DP" not in str(size), small="own_module" if size == "own" else "size")
    line, q = rack_outline(n, m, a, thin, cut[1], H)
    back = H - m - q["hf"]
    HW, HB = hole_wide * one, head_wide * one
    hc = _whole(hole_count, "hole_count", 0, 60) if hole_wide else 0
    _need(back >= max(1.5 * m, max(HW, HB) + 2 if hc else 0), f"too little is left under the teeth{' for these holes' if hc else ''}: at least {_says(m + q['hf'] + max(1.5 * m, max(HW, HB) + 2 if hc else 0), mm)}", "high")
    part = extrude(_face(line), -wide * k)
    if hc:
        gap, y = n * q["p"] / hc, m - H + back / 2
        _need(gap >= max(HW, HB) + 1, "the holes run into one another: fewer, or smaller", "hole_count")
        for i in range(hc):
            at = Pos((-n * q["p"] / 2 + (i + 0.5) * gap) * k, y * k, 0)
            part -= at * Cylinder(HW / 2 * k, wide * k, align=(Align.CENTER, Align.CENTER, Align.MAX))
            if HB:
                _need(HB > HW, "the head is wider than the hole", "head_wide")
                _need(0 < head_deep * one < wide - 1, f"less than the rack is wide, which is {_says(wide, mm)}", "head_deep")
                part -= at * Cylinder(HB / 2 * k, head_deep * one * k, align=(Align.CENTER, Align.CENTER, Align.MAX))
    _told(cut, wide)
    pin = round(1.728 * m / IN, 4) * IN if "DP" in str(size) else max(0.5, round(1.7 * m * 2) / 2)
    space = q["p"] - q["s"]
    _teeth("y", -q["hf"], m)
    _check("Height, back to the tips", H)
    _check(f"Back to the top of a pin of {_says(pin, 'DP' not in str(size))}", H - m - space / 2 / tan(radians(a)) + pin / 2 / sin(radians(a)) + pin / 2, (-0.05, 0))
    _check("Tooth to tooth", q["p"])
    _check("Back to the pitch line", H - m)
    mill.say_note(f"{n} teeth, module {m:.4g} ({IN / m:.4g} DP), {a:g} degrees. A gear without shift has its middle half its pitch diameter over the pitch line, which is {_says(H - m, mm)} from the back. The ends lie in the middle of a space: the next rack goes on there")
    return part


def clock_wheel(teeth=60, own_module=1.5, mate=8, make="the wheel", width=3, cutter="the biggest that fits", typed_in="mm", **body):
    """A clock's wheel, or the pinion it drives, with the teeth of BS 978 part 2. mate: the leaves of the pinion"""
    import mill
    mm = typed_in == "mm"
    one, m = Unit(1 if mm else IN), module_of("own", own_module)
    z, leaves = _whole(teeth, "teeth", 20, 300), _whole(mate, "mate", 6, 20)
    _need(z / leaves >= 3, f"a clock's wheel has at least 3 times the leaves of its pinion: {3 * leaves} or more", "teeth")
    pinion = make == "the pinion"
    mine, other = (leaves, z) if pinion else (z, leaves)
    wide = width * one
    _need(0.3 <= wide <= 15 * m, f"at most {_says(15 * m, mm)} for these teeth", "width")
    cut = _cutter(cutter, lambda d: Clock(mine, m, other, pinion, d), mm=True, small="own_module")
    g = Clock(mine, m, other, pinion, cut[1])
    part = _wheel(_face(g.outline()), wide, g.rf, ring=m, typed_in=typed_in, **body)
    _teeth("r", g.rf, g.ra)
    _told(cut, wide)
    _check("Outside diameter", 2 * g.ra)
    _check("Root diameter", 2 * g.rf)
    _check("Tooth at the pitch circle", g.s)
    dist = (z + leaves) * m / 2
    _check(f"Middle to middle, with {other} {'teeth' if pinion else 'leaves'}", dist)
    mill.say_note(f"BS 978 part 2, module {m:.4g}: {z} teeth drive {leaves} leaves{f', form {g.form}' if pinion else ''}. Middles {dist:.4g} mm apart. For clocks, where the wheel drives the pinion; not for power")
    return part


def belt_pulley(teeth=24, belt="HTD 5M", belt_wide=15, cutter="the biggest that fits", flanges="as rings of their own", typed_in="mm", **body):
    """A pulley for a toothed belt. belt_wide: mm. Its flanges would hide the teeth from the cutter: they are rings of their own (make="a flange" makes one)"""
    from build123d import Align, Circle, Cylinder, PolarLocations, extrude
    import mill
    make = body.pop("make", "the pulley")
    b, k = BELTS[belt], _k()
    z = _whole(teeth, "teeth", b["least"], 200)
    _need(3 <= belt_wide <= 100, "how wide the belt is, in mm: 3 to 100", "belt_wide")
    cut = _cutter(cutter, lambda d: Pulley(z, belt, d), mm=True, small="belt")
    g = Pulley(z, belt, cut[1])
    wide = belt_wide + (b["more"] if flanges != "none" else max(3.0, b["more"] + 2))
    big, sr = 2 * (g.ra + b["flange"]), 3 if g.rf < 30 else 4
    # the flanges' screws: M3 or M4 on a circle under the teeth, where there is room for them
    screw, drill, free = ("M3x0.5", 2.5, 3.4) if g.rf < 30 else ("M4x0.7", 3.3, 4.5)
    D = (body.get("bore") or 0) * Unit(1 if typed_in == "mm" else IN)
    circle = g.rf - free / 2 - 1.2
    if flanges != "none":
        wall = (D + 2 * 2.8) / 2 + drill / 2 + 1 if D else 4
        _need(circle >= wall, f"no room for the flanges' screws between the bore and the teeth: more teeth, a smaller bore, or no flanges", "flanges")
    top = (Align.CENTER, Align.CENTER, Align.MAX)
    if make == "a flange":
        _need(flanges != "none", "choose flanges first", "make")
        t = 1.5
        part = extrude(Circle(big / 2 * k) - Circle(max(D / 2 + 0.25, 1) * k), -t * k)
        part -= PolarLocations(circle * k, 3) * Cylinder(free / 2 * k, t * k, align=top)
        _check("Outside diameter", big)
        mill.say_note(f"Two of these, one on each side, with {screw.split('x')[0]} screws. Break the edge that the belt runs along")
        return part
    if flanges != "none":
        _need(body.get("hub", "none") == "none", "not under a flange: choose no flanges, or no hub", "hub")
        _need(body.get("web", "none") == "none" and body.get("holes", "none") == "none", "not with flanges, whose screws are there: choose none", "holes")
    part = _wheel(_face(g.outline(), z), wide, g.rf, ring=b["pitch"] / 3, typed_in=typed_in, **body)
    if flanges != "none":
        part -= mill.tapped_hole(screw, at=[(circle * k * cos(t), circle * k * sin(t)) for t in (pi / 3, pi, 5 * pi / 3)])
    _told(cut, wide, "belt_wide", wide - belt_wide)
    _teeth("r", g.rf, g.ra)
    _check("Outside diameter", 2 * g.ra, (0, 0.05) if belt[0] != "T" else (-0.05, 0))
    _check("Bottom of the grooves, diameter", 2 * g.rf)
    _check("Groove, width at the outside", g.wide)
    mill.say_note(f"{belt}, {z} teeth, pitch diameter {2 * g.r:.3f} mm, outside {2 * g.ra:.3f} mm, {wide:g} mm wide for a belt of {belt_wide:g}"
                  + ("" if b["sure"] else ". The maker does not publish this groove: its depth and outside are the maker's, its curve is as near as public numbers get. Lay the belt in before you make many"))
    return part
