#!/usr/bin/env python3
"""Gears, racks, clock wheels and belt pulleys (planner/python/gear_teeth.py): the tooth forms against printed tables, the arcs against the true curve, pairs turned against each other, and some of
the examples built. All of them: examples/gears.py.

The tables: over pins 1.728 (a maker's technical tables, some of them the same in a machinists' handbook), span and ring (a gear maker's technical reference), ring between pins
(two worked examples of makers of measuring pins), outsides of pulleys (makers' lists, ISO 17396, ISO 13050), clock wheels (BS 978 part 2)."""
import sys
import unittest
from math import cos, hypot, pi
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import gear_teeth as g  # noqa: E402

try:
    import build123d  # noqa: F401
    import gears
except ImportError:
    gears = None

T = g.Teeth


class Forms(unittest.TestCase):
    def test_over_pins(self):
        for z, m in [(18, 20.384), (19, 21.320), (20, 22.390), (21, 23.332), (24, 26.400), (25, 27.351), (30, 32.410), (32, 34.413), (36, 38.418), (40, 42.422), (41, 43.392), (50, 52.429), (64, 66.436), (80, 82.441), (100, 102.446)]:
            self.assertAlmostEqual(T(z, 1, 20, 0).over_pins(1.728), m, delta=0.0006, msg=z)

    def test_span(self):
        for a, z, k, w in [(20, 9, 2, 4.5542), (20, 18, 3, 7.6324), (20, 27, 4, 10.7106), (20, 63, 8, 23.0233), (20, 90, 11, 32.2579), (14.5, 12, 2, 4.6267), (14.5, 25, 3, 7.7380), (14.5, 63, 6, 17.0666), (14.5, 75, 7, 20.1725), (14.5, 87, 8, 23.2785)]:
            t = T(z, 1, a, 0)
            self.assertAlmostEqual(cos(t.angle) * ((k - 1) * pi + t.s + 2 * t.r * g.inv(t.angle)), w, delta=0.0001, msg=(a, z))
        t = T(24, 3, 20, 0.4)
        t.gap()
        self.assertEqual(t.span()[0], 4)
        self.assertAlmostEqual(t.span()[1], 32.8266, delta=0.0001)

    def test_ring_between_pins(self):
        self.assertAlmostEqual(T(40, 1, 20, 0, inside=True).over_pins(1.7), 37.5951, delta=0.0002)
        for z, dp, a, pin, space, m in [(29, 7.2, 20, 0.24, 0.2094, 3.6303), (12, 24, 14.5, 0.06701, 0.068, 0.42787)]:
            t = T(z, 25.4 / dp, a, 0, inside=True)
            t.space = space * 25.4
            self.assertAlmostEqual(t.over_pins(pin * 25.4) / 25.4, m, delta=0.0002)

    def test_clock_and_pulleys(self):
        for wheel, pinion, f in [(48, 6, 1.384), (60, 8, 1.549), (64, 8, 1.552), (75, 10, 1.687), (96, 12, 1.812)]:
            self.assertAlmostEqual(g.clock_factor(wheel, pinion), f, delta=0.0006)
        for belt, z, od in [("GT2 2 mm", 20, 12.22), ("HTD 3M", 20, 18.34), ("HTD 5M", 20, 30.69), ("HTD 5M", 24, 37.06), ("HTD 8M", 24, 59.74), ("HTD 8M", 34, 85.209), ("T5", 20, 30.99), ("T10", 20, 61.80), ("XL", 20, 31.83), ("L", 18, 53.81)]:
            self.assertAlmostEqual(2 * g.Pulley(z, belt, 0.5).ra, od, delta=0.013, msg=belt)

    def test_arcs_lie_on_the_curve(self):
        """the drawn flank against the involute, worked out from the radius alone; and no corner but at the tips"""
        for z, m, a, x, inside in [(8, 5, 20, None, 0), (20, 4.2, 20, None, 0), (60, 1, 14.5, None, 0), (150, 6, 25, 0, 0), (48, 2, 20, 0, 1)]:
            t = T(z, m, a, x, 0.05, 0.7 * m if not inside else 0.4 * m, inside=bool(inside))
            pts, far = [p for p in g.points_of(t.outline(), 0.03 * m) if p[0] > 0 and 0 < p[1] < hypot(*p) * pi / z], 0
            for p in pts:
                R = hypot(*p)
                if min(t.start, t.ra) + 1e-6 < R < max(t.start, t.ra) - 1e-6:
                    q = t._flank(R)
                    far = max(far, hypot(p[0] - q[0], p[1] - q[1]))
            self.assertLess(far, 0.005, (z, m))

    def test_what_is_one_circle_is_one_piece(self):
        """at each tip and in each space two halves meet: the kernel takes minutes in a browser to put them together. The outline stays where it was"""
        def area(points):
            return sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(points, points[1:] + points[:1])) / 2
        for t in (T(20, 4.2, 20, None, 0.05, 2), T(60, 1, 20, None, 0.02, 0.5), T(48, 2, 20, 0, 0, 0.8, inside=True)):
            was = t.outline()
            now = g._long_arcs(was)
            self.assertLessEqual(len(now), len(was) - 2 * t.z)
            self.assertLess(hypot(now[0][0] - now[-1][-2], now[0][1] - now[-1][-1]), 1e-9)
            a, b = g.points_of(was, 0.002 * t.m), g.points_of(now, 0.002 * t.m)
            self.assertAlmostEqual(area(a) / area(b), 1, delta=1e-7)
            self.assertEqual(g._long_arcs(now), now)
            # (every point of the one lies on the other)
            pieces = [(p, g._middle(p, q[:2], q[-2:]) if len(q) == 4 else None, q[-2:]) for p, q in zip([now[0], *[q[-2:] for q in now[1:]]], now[1:])]
            for p in a[::97]:
                self.assertLess(min(abs(hypot(p[0] - m[0][0], p[1] - m[0][1]) - m[1]) for f, m, e in pieces if m and hypot(p[0] - f[0], p[1] - f[1]) < hypot(e[0] - f[0], e[1] - f[1]) * 1.2 + 1e-9), 1e-8)
        # what only touches, or turns the other way, stays two pieces; straight ones that go on are one
        self.assertEqual(g._long_arcs([(0, 0), (1, 0), (2, 0), (3, 1, 2, 2), (0, 2), (0, 0)]), [(0, 0), (2, 0), (3, 1, 2, 2), (0, 2), (0, 0)])
        self.assertEqual(len(g._long_arcs([(0, 0), (1, -1, 2, 0), (3, 1, 4, 0), (4, 5), (0, 0)])), 5)

    def test_undercut_is_kept_away(self):
        for a, z in [(20, 8), (20, 12), (14.5, 20), (25, 9)]:
            t = T(z, 2, a, None, 0, 1)
            t.gap()
            self.assertFalse(t.undercut)
            self.assertGreater(t.x, 0)

    def test_the_end_mill_goes_through(self):
        """a disc as wide as the end mill, on its way out of a space's bottom, never touches a tooth"""
        for z, m, a, d in [(20, 25.4 / 6, 20, 3.175), (12, 3, 20, 2), (40, 2, 14.5, 2), (24, 3, 25, 1.5)]:
            t = T(z, m, a, None, 0, d)
            self.assertTrue(t.fits)
            pts = [p for p in g.points_of(t.outline(), 0.01 * m) if abs(p[1]) < 2 * m and p[0] > 0]
            for i in range(20):
                c = t.rf + d / 2 + 0.004 * m + i * 0.12 * m
                self.assertGreaterEqual(min(hypot(p[0] - c, p[1]) for p in pts), d / 2 - 0.001, (z, i))

    def test_what_can_not_be_is_said_at_its_field(self):
        for name, make in [("size", lambda: g._cutter("the biggest that fits", lambda d: T(20, 0.2, 20, None, 0, d))), ("cutter", lambda: g._cutter("1/4", lambda d: T(20, 2, 20, None, 0, d))), ("own_module", lambda: g.module_of("own", 0))]:
            with self.assertRaisesRegex(ValueError, f"^At {name}: "):
                make()


@unittest.skipUnless(gears, "build123d is not here")
class Built(unittest.TestCase):
    def test_pairs_run(self):
        for p in [gears.PAIRS[0], gears.PAIRS[3], gears.PAIRS[7]]:
            q = gears.pair(*p)
            self.assertTrue(q["ok"], (p, q))
            self.assertGreater(q["ratio"], 1.05)

    def test_some_are_built(self):
        for i in (1, 20, 26, 31, 40):
            r = gears.checked(*gears.TABLE[i])
            self.assertEqual(r["bad"], [], gears.TABLE[i])
            self.assertTrue(r["part"]["says"])
            lo, hi = next(iter(r["part"]["teeth"].values()))          # (what the drawing says once, not flank by flank)
            self.assertLess(lo, hi)

    def test_fields(self):
        for example, sizes, field in [("spur_gear", {"teeth": 3}, "teeth"), ("spur_gear", {"bore": 3}, "bore"), ("spur_gear", {"cutter": "1/4"}, "cutter"), ("spur_gear", {"width": 5}, "width"), ("spur_gear", {"tip": 0.2}, "tip"), ("ring_gear", {"mate": 44}, "mate"), ("ring_gear", {"width": 0.9}, "width"), ("belt_pulley", {"belt": "GT2 2 mm", "teeth": 40, "bore": 5, "keyway": "none", "belt_wide": 25}, "belt_wide"),
                                      ("ring_gear", {"outside": 4}, "outside"), ("gear_rack", {"high": 0.3}, "high"), ("belt_pulley", {"bore": 45, "flanges": "none"}, "bore"), ("belt_pulley", {"teeth": 5}, "teeth"), ("clock_wheel", {"teeth": 21}, "teeth")]:
            with self.assertRaisesRegex(ValueError, f"^At {field}: ", msg=(example, sizes)):
                gears.built(example, sizes)
        with self.assertRaisesRegex(ValueError, "too big for these teeth: at most about 2.3"):
            gears.built("spur_gear", {"bore": 4})


if __name__ == "__main__":
    unittest.main()
