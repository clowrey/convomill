"""2D affine transforms in XY plus a Z shift/scale: part offset, mirror, scale, rotation,
repeat shifts. The XY part is always a similarity (rotation, uniform scale, optional mirror),
so circles stay circles and arcs stay arcs."""

from __future__ import annotations

import math
from dataclasses import dataclass

EPS = 1e-9


@dataclass(frozen=True)
class Xform:
    a: float = 1.0   # | a b |   x' = a x + b y + tx
    b: float = 0.0   # | c d |   y' = c x + d y + ty
    c: float = 0.0
    d: float = 1.0
    tx: float = 0.0
    ty: float = 0.0
    sz: float = 1.0  # z' = sz z + tz
    tz: float = 0.0

    # --- constructors -------------------------------------------------------------------
    @staticmethod
    def shift(dx=0.0, dy=0.0, dz=0.0):
        return Xform(tx=dx, ty=dy, tz=dz)

    @staticmethod
    def rotation(deg, cx=0.0, cy=0.0):
        r = math.radians(deg)
        co, si = _cos(r), _sin(r)
        # p' = R (p - c) + c
        return Xform(co, -si, si, co, cx - co * cx + si * cy, cy - si * cx - co * cy)

    @staticmethod
    def mirror(mx=False, my=False):
        """mx: mirror X values (x -> -x); my: mirror Y values."""
        return Xform(a=-1.0 if mx else 1.0, d=-1.0 if my else 1.0)

    @staticmethod
    def scaling(s, sz=1.0):
        return Xform(a=s, d=s, sz=sz)

    # --- algebra --------------------------------------------------------------------------
    def then(self, outer: "Xform") -> "Xform":
        """outer(self(p))."""
        o = outer
        return Xform(
            o.a * self.a + o.b * self.c, o.a * self.b + o.b * self.d,
            o.c * self.a + o.d * self.c, o.c * self.b + o.d * self.d,
            o.a * self.tx + o.b * self.ty + o.tx, o.c * self.tx + o.d * self.ty + o.ty,
            o.sz * self.sz, o.sz * self.tz + o.tz)

    def inverse(self) -> "Xform":
        det = self.det
        if abs(det) < 1e-15 or abs(self.sz) < 1e-15:
            raise ValueError("transform cannot be inverted (scale 0)")
        a, b, c, d = self.d / det, -self.b / det, -self.c / det, self.a / det
        return Xform(a, b, c, d, -(a * self.tx + b * self.ty), -(c * self.tx + d * self.ty),
                     1.0 / self.sz, -self.tz / self.sz)

    def apply_xy(self, x, y):
        return self.a * x + self.b * y + self.tx, self.c * x + self.d * y + self.ty

    def apply_z(self, z):
        return self.sz * z + self.tz

    def apply_vec(self, vx, vy):
        return self.a * vx + self.b * vy, self.c * vx + self.d * vy

    # --- properties -----------------------------------------------------------------------
    @property
    def det(self):
        return self.a * self.d - self.b * self.c

    @property
    def mirrored(self):
        return self.det < 0

    @property
    def scale(self):
        return math.sqrt(abs(self.det))

    @property
    def is_identity(self):
        return (abs(self.a - 1) < EPS and abs(self.d - 1) < EPS and abs(self.b) < EPS
                and abs(self.c) < EPS and abs(self.tx) < EPS and abs(self.ty) < EPS
                and abs(self.sz - 1) < EPS and abs(self.tz) < EPS)

    @property
    def mixes_xy(self):
        """True if X output depends on Y input or the other way round (rotation)."""
        return abs(self.b) > EPS or abs(self.c) > EPS

    def map_angle(self, deg):
        """Direction angle (degrees CCW from +X) after the transform."""
        r = math.radians(deg)
        vx, vy = self.apply_vec(_cos(r), _sin(r))
        return norm_deg(math.degrees(math.atan2(vy, vx)))

    def is_similarity(self, tol=1e-7):
        # columns orthogonal and of equal length
        dot = self.a * self.b + self.c * self.d
        n1 = self.a * self.a + self.c * self.c
        n2 = self.b * self.b + self.d * self.d
        return abs(dot) < tol and abs(n1 - n2) < tol * max(1.0, n1)


def _cos(r):
    v = math.cos(r)
    return 0.0 if abs(v) < 1e-15 else v


def _sin(r):
    v = math.sin(r)
    return 0.0 if abs(v) < 1e-15 else v


def norm_deg(a):
    """Angle in (-180, 180], with values within 1e-9 of an integer snapped to it."""
    a = math.fmod(a, 360.0)
    if a <= -180.0:
        a += 360.0
    elif a > 180.0:
        a -= 360.0
    r = round(a)
    if abs(a - r) < 1e-9:
        a = float(r)
        if a == -180.0:
            a = 180.0
    return a + 0.0


def compose(layers):
    """Compose transforms given outermost first: compose([A, B, C])(p) = A(B(C(p)))."""
    t = Xform()
    for layer in reversed(layers):
        t = t.then(layer)
    return t
