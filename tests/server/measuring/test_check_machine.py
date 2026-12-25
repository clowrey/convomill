"""Check the machine (check_sums.py, check_machine.py, check_ring.py): made-up mills with known faults are measured through the very steps
that an operator is led through, and the faults have to come back within what is said of the spread. Then the console's side of it on the mock
machine. On LinuxCNC's own motion it is tried by tests/linuxcnc/run-machine-check.sh."""
import dataclasses
import json
import math
import random
import re
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import server
import check_machine as cm
import check_ring
import check_sums as sums
import touch_probe as tp
from check_sums import Show
from lcnc_backend import make_backend

FOOT = 12.0


class Mill:
    """A mill between the motor and the table: play when it turns round, a wrong scale, Y that leans, and a hand that reads with some noise.
    A square block (own: how far its corner is off a right angle) and a touch probe over it are there too."""

    def __init__(self, lost=(0, 0, 0), off=(0, 0, 0), lean=0.0, noise=0.0, own=0.0, creep=0.0, seed=1, fine=0.0):
        self.lost, self.off, self.lean, self.noise, self.own, self.creep = lost, off, lean, noise, own, creep
        self.rnd, self.fine = random.Random(seed), fine
        self.told = [5.0, 5.0, 0.0]
        self.table = [v - b / 2 for v, b in zip(self.told, lost)]         # it stands behind by half its play
        self.reads = 0
        self.face = None                         # (axis, way, true place) of what the probe meets, or a function of the true place

    def go(self, axis, to):
        i = "XYZ".index(axis)
        self.told[i] = to
        self.table[i] = min(max(self.table[i], to - self.lost[i] / 2), to + self.lost[i] / 2)

    def true(self, axis):
        x, y, z = (v * (1 + e) for v, e in zip(self.table, self.off))
        return {"X": x - self.lean * y, "Y": y, "Z": z}[axis]

    def read(self, v):
        self.reads += 1
        v += self.rnd.gauss(0, self.noise) + self.creep * self.reads
        return round(v / self.fine) * self.fine if self.fine else v

    # ---- as touch_probe's Cycle wants a machine
    def pos(self):
        return list(self.told)

    def limits(self):
        return {a: (-20.0, 20.0) for a in "XYZ"}

    def touching(self):
        return self.face is not None and self.face(self.true("X"), self.true("Y")) <= 0

    def move(self, target, feed, guard, code="G38.3"):
        (axis, to), = target.items()
        i = "XYZ".index(axis)
        at, away = self.told[i], code == "G38.5"
        if guard and self.touching() != away:
            raise AssertionError("LinuxCNC would refuse it")
        sign, step, before = math.copysign(1, to - at), 0.002, None
        while abs(to - self.told[i]) > 1e-12:
            before = self.told[i], self.table[i]
            self.go(axis, to if abs(to - self.told[i]) <= step else self.told[i] + sign * step)
            if guard and self.touching() != away:
                if step > 0.00001:                                       # once more from just before, in finer steps
                    (self.told[i], self.table[i]), step = before, step / 5
                    continue
                hit = self.pos()
                hit[i] += self.rnd.gauss(0, self.noise)
                self.go(axis, self.told[i] + sign * 0.0001)              # it runs on a little; what counts is where it was
                return hit
        return None

    leave = lambda self, target, feed: self.move(target, feed, True, "G38.5")  # noqa: E731


def lies(m, turned):
    """How the front edge of the block runs (y for each inch of x) and its side edge (x for each inch of y). It is clamped a little askew,
    otherwise each time, and turned over its own error lies the other way."""
    askew = 0.004 if turned else -0.003
    return askew, m.own * (1 if turned else -1) - askew


def measured(kind, m, show=Show(), facts=None, before=None, at=None, **opts):
    """the whole check on a made-up mill, step by step, with an operator who does what it says"""
    o, why = cm.checked(kind, {"clear": True, **opts})
    assert o, why
    plan, got = cm.steps(kind, o, show), []
    axis, p = o.get("axis", "X"), 1 if o.get("push", "+") == "+" else -1
    zero, dial, first = None, 0.0, None
    for s in plan:
        if s.get("zero"):
            zero = m.pos()
            edge0, dial = (m.true("X"), m.true("Y")), m.true(axis)
        if isinstance(s.get("go"), list):
            for a, d, _f in s["go"]:
                m.go(a, zero["XYZ".index(a)] + d)
            if s.get("then"):
                dial = m.true(axis)
        elif s.get("go") == "turn":
            got.append({"rpm": m.speed(s["rpm"], s["gear"])})
            continue
        elif s.get("go"):
            x, y, name = m.true("X"), m.true("Y"), s["go"]
            if name in ("again", "lost") or name == "stop" and first is None:
                stop = m.true(axis) + p * 0.3
                m.face = lambda x, y: p * (stop - (x if axis == "X" else y))
            elif name in ("stop", "block"):
                m.face = lambda x, y, w=stop - p * (o["length"] if name == "block" else 0): p * (w - (x if axis == "X" else y))
            else:
                askew, slope = lies(m, len(got) >= 2)
                m.face = {"front": lambda X, Y: y + 0.2 + askew * (X - x) - Y, "left": lambda X, Y: x + 0.2 + slope * (Y - y) - X, "right": lambda X, Y: X - (x - 0.2 + slope * (Y - y))}[name]
            g = {"at": cm.cycle(name, m, o, 0.25, lambda t: None, show.size, first)}
            if name == "stop" and first is None:
                first = g["at"]
            got.append(g)
            continue
        if not s.get("ask"):
            got.append(None)
            continue
        if kind == "square":
            (askew, slope), dx, dy = lies(m, s["turned"]), m.true("X") - edge0[0], m.true("Y") - edge0[1]
            near = dy - askew * dx if s["edge"] == "front" else (dx - slope * dy) * (-1 if s["turned"] else 1)
            got.append({"r": m.read(near)})
        elif kind == "tram":
            got.append({k: m.read(v) for k, v in m.sweep.items()})
        elif kind == "ring":
            got.append({f"d{j}": m.read(v) for j, v in enumerate(m.ring[s["band"]])})
        elif o["how"] == "rule":
            got.append({"r": round((m.true(axis) - dial) * p / 0.01 + m.rnd.gauss(0, 0.3)) * 0.01 + 1.0})
        else:
            got.append({"r": m.read(p * (m.true(axis) - dial) + (o["length"] if s.get("with") else 0))})
    return cm.judge(kind, o, plan, got + [None] * (len(plan) - len(got)), {"gears": None, **(facts or {})}, show, before, at)


class Configured(Mill):
    """The same mill driven as LinuxCNC drives it, with SCALE and BACKLASH out of the joint's section. As its motion/control.c and stepgen have it:
    the motor is told the place and half of BACKLASH on top, on the side it goes to; the steps are that times SCALE, and the screw has its true steps an inch."""

    def __init__(self, ini, steps, **kw):
        super().__init__(**kw)
        self.ini, self.steps, self.way = ini, steps, [1, 1, 1]
        self.table = [self.motor(i) for i in range(3)]

    def motor(self, i):
        has = cm.section(self.ini, f"JOINT_{i}")
        return (self.told[i] + self.way[i] * float(has.get("BACKLASH", 0)) / 2) * float(has["SCALE"]) / self.steps[i]

    def go(self, axis, to):
        i = "XYZ".index(axis)
        if to != self.told[i]:
            self.way[i] = 1 if to > self.told[i] else -1
        self.told[i] = to
        m = self.motor(i)
        self.table[i] = min(max(self.table[i], m - self.lost[i] / 2), m + self.lost[i] / 2)


class WhatIsProposedPutsItRight(unittest.TestCase):
    """A fault, the check, its value written into the file, the check once more: nothing is left. The other way round it would be twice as much"""

    def test_backlash_and_scale(self):
        for how in ("indicator", "probe"):
            for push in "+-":
                for turned in (1, -1):                              # (a motor that turns the other way: its SCALE has a minus)
                    for had in (0, 0.001, 0.007):                   # nothing taken off yet, too little, too much
                        with self.subTest(how=how, push=push, turned=turned, had=had), tempfile.TemporaryDirectory() as d:
                            ini = Path(d) / "mill.ini"
                            ini.write_text("".join(f"[JOINT_{i}]\nSCALE = {4000 * turned}\nBACKLASH = {had}\n" for i in range(3)))
                            true = (3988.0 * turned, 4010.0 * turned, 4000.0 * turned)
                            for axis, n in (("X", 0), ("Y", 1)):
                                for kind, start, more in (("lost", (0.004, 0.0025)[n] - had, {}), ("scale", (4000 / 3988, 4000 / 4010)[n] - 1, {"length": 4.0})):
                                    for turn in range(2):
                                        m = Configured(ini, true, lost=(0.004, 0.0025, 0), noise=0.00005)
                                        r = measured(kind, m, facts=cm.machine_facts(ini, False), how=how, axis=axis, push=push, **more)
                                        if how == "probe" and kind == "lost" and (turn or start < 0):       # it can't tell too much from nothing, and says so
                                            self.assertEqual((r["change"], r["good"]), ([], "ok"), r["text"])
                                            self.assertIn("can't show whether that is too much", r["text"])
                                            self.assertAlmostEqual(r["value"], 0, delta=0.0003)
                                            break
                                        self.assertAlmostEqual(r["value"], 0 if turn else start, delta=0.0003, msg=r["text"])
                                        if turn:
                                            self.assertEqual((r["change"], r["good"]), ([], "good"), r["text"])
                                            break
                                        lines = cm.lines_to_change(ini, axis, r["change"], False)
                                        self.assertEqual([(q["section"], q["what"]) for q in lines], [(f"[JOINT_{n}]", "BACKLASH" if kind == "lost" else "SCALE")], r["text"])
                                        parts = ini.read_text().split("[JOINT_")
                                        parts[n + 1] = "\n".join(f"{lines[0]['what']} = {lines[0]['new']}" if s.startswith(lines[0]["what"]) else s for s in parts[n + 1].split("\n"))
                                        ini.write_text("[JOINT_".join(parts))


class FaultsComeBack(unittest.TestCase):
    """scale 0.3 % off, 0.004 lost, 0.002 in a foot out of square, noise: in inches and in millimetres"""

    def within(self, r, want, least=0.0):
        self.assertIsNotNone(r["off"], r)
        self.assertLessEqual(abs(r["value"] - want), 1.6 * r["off"] + least, r["text"])

    def test_lost_motion(self):
        for mm in (False, True):
            for how in ("indicator", "probe"):
                for axis in "XYZ" if how == "indicator" else "XY":
                    for push in "+-":
                        for seed in range(4):
                            m = Mill(lost=(0.004, 0.0025, 0.006), off=(0.003, -0.002, 0), noise=0.0002, fine=0.0001, seed=seed)
                            r = measured("lost", m, Show(mm), {axis: 0.0}, how=how, axis=axis, push=push)
                            b = m.lost["XYZ".index(axis)]
                            self.within(r, b, 0.0001)
                            self.assertIn(r["good"], ("ok",) if axis == "Y" else ("ok", "bad"))
                            self.assertEqual(r["change"][0]["what"], "BACKLASH")
                            self.assertAlmostEqual(r["change"][0]["new"], b, delta=0.0006)
                            self.assertIn("mm" if mm else " in", r["text"])

    def test_what_linuxcnc_takes_off_already_is_added_to(self):
        r = measured("lost", Mill(lost=(0.002, 0, 0), noise=0.0001), facts={"X": 0.003})
        self.assertAlmostEqual(r["change"][0]["new"], 0.005, delta=0.0004)
        # too much is taken off: the machine goes too far when it turns round
        r = sums.lost([(0.001, -0.001)] * 3, 1, Show(), 0.005)
        self.assertAlmostEqual(r["change"][0]["new"], 0.003)
        self.assertIn("too far", r["text"])
        # and with nothing set that can't be: the other button was meant
        r = sums.lost([(0.001, -0.001)] * 3, 1, Show(), None)
        self.assertEqual((r["good"], r["change"]), ("unsure", []))

    def test_lost_motion_that_is_for_a_spanner(self):
        r = measured("lost", Mill(lost=(0.018, 0, 0), noise=0.0002), facts={"X": 0})
        self.assertEqual((r["good"], r["change"]), ("bad", []))
        self.assertIn("gib", r["do"][0])
        r = measured("lost", Mill(lost=(0.006, 0, 0), noise=0.0002), facts={"X": 0})
        self.assertIn("crutch", " ".join(r["do"]))
        # more play than it goes past the place
        r = measured("lost", Mill(lost=(0.03, 0, 0)), past=0.03)
        self.assertEqual((r["good"], r["change"]), ("bad", []))
        r = measured("lost", Mill(noise=0.0001), facts={"X": 0})
        self.assertEqual((r["good"], r["change"]), ("good", []))

    def test_nothing_is_proposed_from_few_readings_or_from_some_that_do_not_agree(self):
        self.assertEqual(sums.lost([(0, 0.004)], 1, Show())["change"], [])
        self.assertEqual(sums.lost([(0, 0.004), (0, 0.004)], 1, Show())["good"], "unsure")
        r = sums.lost([(0, 0.004), (0, 0.009), (0, 0.0005)], 1, Show())
        self.assertEqual((r["good"], r["change"]), ("unsure", []))
        self.assertEqual(sums.scale([(0, 0.009)] * 2, 1, 3, Show())["change"], [])
        self.assertEqual(sums.scale([(0, 0.02), (0, -0.02), (0, 0.009)], 1, 3, Show())["change"], [])

    def test_scale(self):
        for mm in (False, True):
            for how in ("indicator", "probe"):
                for axis in "XY":
                    for push in "+-":
                        for seed in range(3):
                            m = Mill(lost=(0.004, 0.0025, 0), off=(0.003, -0.002, 0), noise=0.0002, fine=0.0001, seed=seed)
                            r = measured("scale", m, Show(mm), how=how, axis=axis, push=push)
                            e = m.off["XYZ".index(axis)]
                            self.within(r, e, 0.00005)
                            self.assertAlmostEqual(r["change"][0]["by"], 1 / (1 + e), delta=0.0003)
                            self.assertIn("too far" if e > 0 else "too short", r["text"])

    def test_scale_on_a_rule_shows_big_errors_only(self):
        r = measured("scale", Mill(off=(0.006, 0, 0)), how="rule", way=20)
        self.within(r, 0.006)
        self.assertEqual(r["change"][0]["what"], "SCALE")
        r = measured("scale", Mill(off=(0.0002, 0, 0)), how="rule", way=10)
        self.assertEqual((r["good"], r["change"]), ("ok", []))
        self.assertIn("No error that this could show", r["text"])

    def test_scale_that_is_another_gearing(self):
        for e, said in ((5 / 5.08 - 1, "metric"), (5.08 / 5 - 1, "0.2 in a turn"), (1.0, "2 to 1"), (-0.5, "2 to 1"), (-0.2, "5 turns")):
            r = sums.scale([(0, -3 * e)] * 3, 1, 3, Show())
            self.assertIn(said, r["text"])
            self.assertEqual((r["good"], r["change"]), ("bad", []), e)
        r = sums.scale([(0, -3 * 0.1)] * 3, 1, 3, Show())
        self.assertIn("typed right", r["do"][0])
        self.assertEqual(r["change"], [])

    def test_a_screw_that_is_worn_unevenly_gets_no_scale(self):
        before = [{"value": 0.0002, "off": 0.0001, "at": -10.0}]
        r = measured("scale", Mill(off=(0.003, 0, 0), noise=0.0001), before=before, at=4.0)
        self.assertEqual(r["change"], [])
        self.assertIn("COMP_FILE", r["do"][0])
        r = measured("scale", Mill(off=(0.003, 0, 0), noise=0.0001), before=[{"value": 0.003, "off": 0.0001, "at": -10.0}], at=4.0)
        self.assertEqual(len(r["change"]), 1)

    def test_the_same_place_again(self):
        r = measured("again", Mill(noise=0.0001, fine=0.0001))
        self.assertEqual(r["good"], "good")
        r = measured("again", Mill(noise=0.0012, fine=0.0001), how="probe")
        self.assertEqual(r["good"], "bad")
        self.assertIn("gib", r["do"][0])
        r = measured("again", Mill(creep=0.0003, noise=0.0001), axis="Y")
        self.assertIn("creeps", r["text"])
        self.assertIn("warm", r["do"][0])

    def test_square(self):
        for mm in (False, True):
            for lean in (0.002 / FOOT, -0.004 / FOOT):
                for how in ("indicator", "probe"):
                    for seed in range(4):
                        m = Mill(lost=(0.004, 0.003, 0), off=(0.003, 0, 0), lean=lean, own=0.0006, noise=0.00005, seed=seed)
                        r = measured("square", m, Show(mm), how=how, along=5, deep=5)
                        self.within(r, lean, 0.00002)
                        self.assertAlmostEqual(r["own"], 0.0006, delta=0.00005)
                        self.assertIn("left" if lean > 0 else "right", r["text"])
                        self.assertEqual(r["change"], [])
        # a square that is trusted: its own error is in it, and that is said
        r = measured("square", Mill(own=0.0006), turn="no")
        self.assertAlmostEqual(abs(r["value"]), 0.0006, delta=0.00003)
        self.assertIn("not turned over", r["more"][0])

    def test_tram(self):
        m = Mill(noise=0.0001)
        m.sweep = {"right": -0.003, "back": -0.0015, "left": 0.003, "front2": 0.0}        # it leans: left 0.006 nearer than right over 10 in
        r = measured("tram", m)
        self.assertAlmostEqual(r["lr"], 0.006, delta=0.0003)
        self.assertIn("Turn the head clockwise", r["do"][0])
        self.assertIn("front has to come up", r["do"][1])
        self.assertIn("hollow by 0.0009 in", r["more"][0])
        self.assertEqual(r["good"], "bad")
        m.sweep = {"right": 0.0002, "back": 0.0, "left": 0.0, "front2": 0.0}
        self.assertEqual(measured("tram", m)["good"], "good")
        m.sweep = {"right": 0.003, "back": 0.0, "left": 0.0, "front2": 0.004}
        self.assertEqual(measured("tram", m)["good"], "unsure")

    def test_what_a_leaning_head_leaves_is_what_a_cutter_would(self):
        across, cutter, a = 10.0, 3.0, 0.006
        r = sums.tram([{"front": 0, "right": -a / 2, "left": a / 2, "back": 0, "front2": 0}] * 2, across, Show(), cutter)
        # the disc under the leaning cutter, passed along X: the lowest it reaches at each place across the pass
        low = lambda y: min(a / across * cutter / 2 * math.cos(t) for t in [math.radians(d) for d in range(0, 360)] if abs(cutter / 2 * math.sin(t) - y) < 0.05)  # noqa: E731
        self.assertAlmostEqual(float(re.search(r"along X each pass is hollow by ([\d.]+)", r["more"][0])[1]), -low(0), delta=0.00006)

    def test_spindle(self):
        rows = lambda g, f: [{"gear": g, "asked": s, "got": s * f} for s in (500, 1200, 2200)]  # noqa: E731
        gears = {"high": 0.016, "low": 0.142857}
        self.assertEqual(sums.spindle(rows("", 1.01))["good"], "good")
        r = sums.spindle(rows("high", 1.12) + rows("low", 1.0), gears)
        self.assertEqual([(c["what"], round(c["new"], 6)) for c in r["change"]], [("HZ_PER_RPM_HI", round(0.016 / 1.12, 6))])
        r = sums.spindle(rows("high", 0.016 / 0.142857), gears)
        self.assertIn("other gear", r["text"])
        self.assertEqual(r["change"], [])
        r = sums.spindle([{"gear": "", "asked": 500, "got": 380}, {"gear": "", "asked": 1200, "got": 1080}, {"gear": "", "asked": 2200, "got": 2080}])
        self.assertIn("different share", r["text"])
        self.assertEqual(r["change"], [])
        self.assertEqual(sums.spindle(rows("", 1.8))["change"], [])

    def test_ring(self):
        for mm in (False, True):
            for seed in range(5):
                faults = dict(ex=0.003, ey=0.0, lean=0.002 / FOOT * 4, bx=0.004, by=0.0015, plus=0.0022)
                m = Mill(noise=0.0001, fine=0.0001, seed=seed)
                m.ring = {"upper": sums.ring_sizes(2.5, 1, **faults, cutter=0.375), "lower": sums.ring_sizes(2.56, -1, **faults, cutter=0.375)}
                r = measured("ring", m, Show(mm), dia=2.5, cutter=0.375)
                self.assertAlmostEqual(r["bx"], 0.004, delta=0.0005)
                self.assertAlmostEqual(r["by"], 0.0015, delta=0.0005)
                self.assertAlmostEqual(r["stretch"], 0.003, delta=0.0002)
                self.assertAlmostEqual(r["lean"], faults["lean"], delta=0.0002)
                self.assertEqual(r["good"], "bad")
                self.assertRegex(" ".join(r["do"]), r"oval along X.*Y leans to the left.*X loses.*Y loses")
        r = sums.ring(sums.ring_sizes(2.5, 1), sums.ring_sizes(2.56, -1), 2.5, Show(), 2.56)
        self.assertEqual((r["good"], r["do"]), ("good", []))
        r = sums.ring(sums.ring_sizes(2.5, 1, bx=0.004, by=0.004), None, 2.5, Show())
        self.assertIn("lower band", r["do"][0])

    def test_the_ring_sizes_are_those_of_a_circle_that_a_faulty_mill_goes(self):
        """ring_sizes() against the made-up mill itself, sent round in small steps"""
        for turn in (1, -1):
            m = Mill(lost=(0.004, 0.0015, 0), off=(0.003, -0.001, 0), lean=0.0007)
            ref, far = Mill(), {}
            for d in range(-900, 7200):                   # once round, and a bit before it so that the play is taken up
                a = -turn * math.radians(d / 20)
                for q in (m, ref):
                    q.go("X", 1.5 * math.cos(a))
                    q.go("Y", 1.5 * math.sin(a))
                if d >= 0:
                    far[round(-turn * d / 20 % 360, 2)] = (m.true("X"), m.true("Y"))
            # a circle that is a little out: how far it reaches in a direction is what a flat jaw touches
            # (the cutter's middle went it; the cutter takes its own width off)
            got = [max(x * math.cos(t) + y * math.sin(t) for x, y in far.values()) - min(x * math.cos(t) + y * math.sin(t) for x, y in far.values()) - 0.5 for t in map(math.radians, sums.ANGLES)]
            for g, w in zip(got, sums.ring_sizes(2.5, turn, 0.003, -0.001, 0.0007, 0.004, 0.0015)):
                self.assertAlmostEqual(g, w, delta=0.0003)


class Texts(unittest.TestCase):
    def test_every_step_is_said_in_the_operators_units(self):
        for mm in (False, True):
            for c in cm.CHECKS:
                for how in c["hows"]:
                    o, why = cm.checked(c["kind"], {"how": how, "clear": True, "gears": "both"})
                    self.assertTrue(o, why)
                    for s in cm.steps(c["kind"], o, Show(mm)):
                        t = " ".join(str(s.get(k, "")) for k in ("say", "note", "hold"))
                        self.assertNotRegex(t, r"[\d.]+ in\b(?! the)" if mm else r"\bmm\b", t)
                        self.assertNotRegex(t, r"\d\.\d{4}|None|\{")

    def test_what_is_asked_for_is_looked_at(self):
        for o in ({"axis": "A"}, {"times": 2}, {"times": 3.5}, {"times": True}, {"past": 9}, {"past": "1"}, {"how": "rule"}, {"push": 1}, {"past": float("nan")}):
            self.assertIsNone(cm.checked("lost", o)[0], o)
        self.assertIsNone(cm.checked("no", {})[0])
        self.assertIsNone(cm.checked("lost", None)[0])
        self.assertIn("tick the box", cm.checked("spindle", {})[1])
        self.assertIn("mm", cm.checked("lost", {"past": 9, "mm": True})[1])


class TheMachinesFile(unittest.TestCase):
    INI = "[EMC]\nMACHINE = Old mill\n[KINS]\nKINEMATICS = trivkins coordinates=XYYZ kinstype=BOTH\n[JOINT_0]\nSCALE = -500000\n[JOINT_1]\nSCALE = 4000 # steps\nBACKLASH = 0.001\n[JOINT_2]\nSTEP_SCALE = 4000\nENCODER_SCALE = 2000\nOUTPUT_SCALE = 10\n[JOINT_3]\nCOMP_FILE = z.comp\nBACKLASH = 0.002\n"

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.ini = Path(self.tmp.name) / "old.ini"
        self.ini.write_text(self.INI, encoding="utf-8")

    def rows(self, axis, change, metric=False):
        return [(r["section"], r["what"], r["old"], r["new"]) for r in cm.lines_to_change(self.ini, axis, change, metric)]

    def test_which_lines_and_what_to_put_there(self):
        self.assertEqual([cm.joints_of(self.ini, a) for a in "XYZ"], [[0], [1, 2], [3]])
        by = [{"what": "SCALE", "by": 1 / 1.003, "why": ""}]
        self.assertEqual(self.rows("X", by), [("[JOINT_0]", "SCALE", "-500000", "-498504.5")])
        self.assertEqual(self.rows("Y", by), [("[JOINT_1]", "SCALE", "4000 # steps", "3988.0"), ("[JOINT_2]", "STEP_SCALE", "4000", "3988.0"), ("[JOINT_2]", "ENCODER_SCALE", "2000", "1994.0")])
        self.assertEqual(self.rows("Z", by), [("[JOINT_3]", "SCALE", "not there", "")])
        lost = [{"what": "BACKLASH", "old": 0, "new": 0.004, "why": ""}]
        self.assertEqual(self.rows("X", lost), [("[JOINT_0]", "BACKLASH", "not there", "0.0040")])
        self.assertEqual(self.rows("X", lost, True), [("[JOINT_0]", "BACKLASH", "not there", "0.102")])
        self.assertEqual(self.rows("Z", lost)[0][1], "COMP_FILE")               # LinuxCNC does not look at BACKLASH beside one
        self.assertEqual(self.rows("", [{"what": "HZ_PER_RPM_HI", "new": None, "by": 0.9, "why": ""}])[0][3], "")
        self.assertEqual(self.ini.read_text(encoding="utf-8"), self.INI)
        self.assertEqual(cm.machine_facts(self.ini, False)["Y"], 0.001)

    def test_the_mills_own_files_are_read_and_not_written(self):
        here = folders.REPO / "linuxcnc/convomill-ethercat/convomill-mill.ini"
        if not here.is_file():
            self.skipTest("no real mill's files here")
        before = here.read_bytes()
        self.assertEqual(self.ini and [cm.joints_of(here, a) for a in "XYZ"], [[0], [1], [2]])
        self.assertEqual(cm.machine_facts(here, False)["gears"], {"high": 0.016, "low": 0.142857})
        self.assertEqual(cm.lines_to_change(here, "X", [{"what": "SCALE", "by": 1.003, "why": ""}], False)[0]["new"], "1003000.0")
        self.assertEqual(here.read_bytes(), before)
        for name in ("check_machine.py", "check_sums.py", "check_ring.py"):
            src = (folders.REPO / name).read_text(encoding="utf-8")
            self.assertEqual(len(re.findall(r"write_text|write_bytes|open\(", src)), 1 if name == "check_machine.py" else 0, "only the results are written")


class Ring(unittest.TestCase):
    """the program of the ring, followed line by line: a height map would be too coarse for what it is about"""

    def path(self, text):
        k = 25.4 if re.search(r"\bG21\b", text) else 1.0
        at, mode = [0.0, 0.0, 9.0], "G0"
        for line in text.splitlines():
            line = re.sub(r"\(.*?\)", "", line)
            words = dict(re.findall(r"([XYZIJF])(-?[\d.]+)", line))
            g = re.match(r"G([0123])\b", line)
            if not g:
                continue
            mode, to = f"G{g[1]}", [float(words[a]) / k if a in words else at[i] for i, a in enumerate("XYZ")]
            if mode in ("G0", "G1"):
                n = max(2, int(math.dist(at, to) / 0.01))
                for s in range(1, n + 1):
                    yield mode, [a + (b - a) * s / n for a, b in zip(at, to)]
            else:
                cx, cy = at[0] + float(words["I"]) / k, at[1] + float(words["J"]) / k
                r, start = math.hypot(at[0] - cx, at[1] - cy), math.atan2(at[1] - cy, at[0] - cx)
                for s in range(1, 721):
                    a = start + (-1 if mode == "G2" else 1) * math.radians(s / 2)
                    yield mode, [cx + r * math.cos(a), cy + r * math.sin(a), at[2]]
            at = to

    def test_it_leaves_the_ring_and_no_more(self):
        for cutter, dia, block, high, stuff, mm in ((0.5, 2.5, 2.75, 0.2, "aluminium", False), (0.375, 1.5, 2.0, 0.3, "steel", True), (0.25, 1.0, 1.2, 0.5, "plastic", False), (0.75, 4, 6, 0.25, "aluminium", True)):
            self.assertEqual(check_ring.why_not(dia, block, high, cutter), "")
            text, r, done = check_ring.program(7, cutter, dia, block, high, stuff, 2400, mm), cutter / 2, {}
            deepest, before = 0.0, None
            for mode, (x, y, z) in self.path(text):
                far = math.hypot(x, y) - r
                deepest = min(deepest, z)
                if z < -0.0205:
                    self.assertGreater(far, (dia / 2 if z > -high - 1e-6 else dia / 2 + check_ring.WIDER) - 0.0002, (mode, x, y, z))
                elif z < 0:
                    self.assertGreater(far, dia / 2 - 0.0205)
                if mode == "G0" and z < 0:             # quick moves below the top: only clear of the block
                    self.assertTrue(abs(x) - r > block / 2 or abs(y) - r > block / 2 or far > dia / 2 + 0.09, (x, y, z))
                if before and before[2] > z + 1e-9 and mode == "G1":        # it goes down beside the block, never into it
                    self.assertGreaterEqual(far, dia / 2 + 0.09)
                before = (x, y, z)
                if mode in ("G2", "G3"):
                    done[(mode, round(z, 4), round(far * 2, 3))] = True
            self.assertAlmostEqual(deepest, -2 * high, places=3)
            self.assertIn(("G2", round(-high, 4), round(dia, 3)), {(m, z, d) for m, z, d in done})
            self.assertIn(("G3", round(-2 * high, 4), round(dia + 2 * check_ring.WIDER, 3)), done)
            self.assertLessEqual(int(re.search(r"S(\d+) M3", text)[1]), 2400)
            self.assertTrue(text.rstrip().endswith("M30"))
        for bad in ((0.9, 2, 0.2, 0.25), (2.5, 2.5, 0.2, 0.5), (2.5, 2.75, 0.2, 1.5), (2.5, 5, 0.2, 0.5), (2.5, 2.75, 0.7, 0.5)):
            self.assertTrue(check_ring.why_not(*bad), bad)


class Console(unittest.TestCase):
    """the service's side, on the mock machine that says it is a real one, with a made-up mill for LinuxCNC's moves"""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        for obj, name in ((tp, "PROBE_FILE"), (server, "LENGTHS_FILE"), (server, "ZEROS_FILE"), (server, "TOOLS_OUT_FILE")):
            p = mock.patch.object(obj, name, Path(self.tmp.name) / f"{name}.json")
            p.start()
            self.addCleanup(p.stop)
        self.be = make_backend(demo=True, program_dir=Path(self.tmp.name) / "programs")
        self.app = server.WebConsole(self.be)
        self.addCleanup(self.app.stop)
        self.be.machine_on(True)
        self.be.home_all()
        self.app.core.set_test_mode("TM0")
        end = time.monotonic() + 5
        while not self.be.poll().all_homed and time.monotonic() < end:
            time.sleep(0.02)
        self.on, self.mill, test, real = False, Mill(lost=(0.004, 0.002, 0), off=(0.003, 0, 0)), self, self.be.poll
        self.be.poll = lambda: dataclasses.replace(real(), backend_name="linuxcnc", probe_on=self.on, pos_mach=tuple(self.mill.pos()))
        self.turned, self.slow = [], False

        class Fake:
            def __init__(self, _backend, stopped, held):
                self.stopped, self.held = stopped, held

            why_not = staticmethod(lambda: "")
            abort = restore = staticmethod(lambda *_a: None)
            feed = staticmethod(lambda: 0.0)

            def __getattr__(self, name):
                return getattr(test.mill, name)

            def move(self, target, feed, guard, code="G38.3"):
                end = time.monotonic() + (5 if test.slow else 0)
                while True:
                    if self.stopped.is_set():
                        raise tp.Halt("Stopped")
                    if not self.held():
                        raise tp.Halt(cm.LET_GO)
                    if time.monotonic() >= end:
                        return test.mill.move(target, feed, guard, code)
                    time.sleep(0.005)

            def turn(self, rpm, say):
                while self.held() and not self.stopped.is_set():
                    say(rpm * 1.1)
                    time.sleep(0.01)
                test.turned.append(rpm)
        self.app.check.rig_of = Fake

    def act(self, do, **q):
        return self.app.check.action({"do": do, **q})

    def ok(self, do, **q):
        r = self.act(do, **q)
        self.assertTrue(r["ok"], r)
        return r

    def run_(self):
        return self.app.check.shown()["run"]

    def hold(self, seconds=20.0):
        """press the button until the step is done"""
        self.ok("go")
        end = time.monotonic() + seconds
        while self.app.check.busy and time.monotonic() < end:
            self.act("hold")
            time.sleep(0.02)
        self.act("let")
        while self.app.check.busy:
            time.sleep(0.01)

    def do_it(self, dial):
        """an operator who does what the page says; dial(): what the indicator would show"""
        zero = 0.0
        while (run := self.run_()):
            if run["zero"]:
                self.ok("zero")
                zero = dial()
                continue
            if run["hold"] and not run["moved"]:
                self.hold()
                if (now := self.run_()) and now["i"] == run["i"]:
                    self.assertEqual(now["bad"], "")
                continue
            if run["then"]:
                zero = dial()
            self.ok("type", values={f["key"]: round(dial(run) - zero, 5) for f in run["ask"]})

    def test_the_mock_says_that_it_needs_a_machine_and_starts_nothing(self):
        app = server.WebConsole(make_backend(demo=True))
        try:
            shown = app.check.shown()
            self.assertEqual((shown["can"], shown["run"], shown["results"]), (False, None, []))
            self.assertEqual(len(shown["checks"]), 7)
            for do in ("begin", "go", "zero", "ring", "type", "end"):
                r = app.check.action({"do": do, "kind": "lost", "opts": {}})
                self.assertFalse(r["ok"])
                self.assertIn("needs a machine", r["message"])
        finally:
            app.stop()

    def test_the_whole_way_and_what_is_kept(self):
        for turn in range(2):
            self.ok("begin", kind="lost", opts={"axis": "X", "times": 3})
            self.do_it(lambda _r=None: self.mill.true("X"))
            last = self.app.check.last
            self.assertAlmostEqual(last["value"], self.mill.lost[0], delta=0.0002)
            self.assertEqual(last["change"][0]["section"], "[JOINT_0]")
            self.mill.lost = (0.007, 0, 0)
        self.assertIn("It has grown since", " ".join(last["more"]))
        shown = self.app.check.shown(True)
        self.assertEqual([r["kind"] for r in shown["results"]], ["lost", "lost"])
        self.assertIn("mm", shown["results"][0]["said"])
        self.assertRegex(shown["results"][0]["when"], r"^\d{4}-\d\d-\d\d$")
        kept = json.loads((Path(self.tmp.name) / "machine_checks.json").read_text())
        self.assertEqual(len(kept), 1)
        self.ok("forget", id=shown["results"][0]["id"])
        self.assertEqual(len(self.app.check.shown()["results"]), 1)
        self.assertFalse(self.act("forget", id=1)["ok"])

    def test_it_moves_only_while_the_button_is_held(self):
        self.ok("begin", kind="lost", opts={"axis": "X"})
        self.assertFalse(self.act("go")["ok"])                      # the place first
        self.ok("zero")
        self.slow = True
        for how in ("let", "silence", "stop", "reset"):
            self.ok("go")
            for _ in range(10):
                self.act("hold")
                time.sleep(0.03)
            self.assertTrue(self.app.check.busy)
            self.assertFalse(self.act("go")["ok"])
            self.assertFalse(self.app.probe._start(self.be.poll(), {"kind": "top"})[0])
            t = time.monotonic()
            if how == "let":
                self.act("let")
            elif how in ("stop", "reset"):
                self.app.command({"stop": "motion_stop", "reset": "reset"}[how])
            while self.app.check.busy and time.monotonic() - t < 3:
                time.sleep(0.005)
            self.assertLess(time.monotonic() - t, 0.6 if how == "silence" else 0.2, how)
            self.assertFalse(self.act("hold")["ok"])                # a late word does not start it again
            self.assertFalse(self.app.check.busy)
            self.assertIn("again", self.run_()["bad"])
            self.assertFalse(self.run_()["moved"])
        self.slow = False
        self.hold()
        self.assertTrue(self.run_()["moved"])

    def test_it_refuses(self):
        self.ok("begin", kind="lost", opts={"axis": "X"})
        self.ok("zero")
        self.mill.go("Y", 5.2)
        self.assertIn("Y was moved", self.act("go")["message"])
        self.mill.go("Y", 5.0)
        self.assertIn("step above", self.act("type", values={})["message"])
        self.ok("end")
        self.assertFalse(self.act("go")["ok"])
        self.ok("begin", kind="scale", opts={"axis": "X", "push": "-", "length": 20})
        self.ok("zero")
        self.hold()
        self.ok("type", values={})
        self.assertIn("end of its travel", self.act("go")["message"])
        self.assertIn("No touch probe is set up", self.act("begin", kind="lost", opts={"how": "probe"})["message"])
        self.be.machine_on(False)
        self.assertFalse(self.act("go")["ok"])

    def test_the_spindle_turns_only_while_it_is_held(self):
        self.assertIn("tick the box", self.act("begin", kind="spindle", opts={})["message"])
        self.ok("begin", kind="spindle", opts={"clear": True, "s1": 500, "s2": 1000, "s3": 2000})
        for rpm in (500, 1000, 2000):
            self.hold(0.3)
            self.assertEqual(self.app.check.state()["fed"], round(rpm * 1.1))
            self.ok("type", values={"rpm": rpm * 1.1})
        self.assertEqual(self.turned, [500, 1000, 2000])
        self.assertIn("10 % too fast", self.app.check.last["text"])

    def test_with_the_probe(self):
        self.assertTrue(self.app.setup_action({"action": "probe", "do": "settings", "tool": 99, "tip": 0.25})["ok"])
        self.ok("begin", kind="scale", opts={"how": "probe", "axis": "X", "length": 3})
        self.assertIn("not in the spindle", self.act("go")["message"])
        self.assertTrue(self.app.setup_action({"action": "probe", "do": "in"})["ok"])
        self.assertIn("finger", self.act("go")["message"])
        self.app.probe.seen = True
        stop = self.mill.true("X") + 0.3
        while (run := self.run_()):
            self.mill.face = lambda x, y, w=stop - (3 if "Lay" in run["say"] else 0): w - x
            self.hold()
        r = self.app.check.last
        self.assertAlmostEqual(r["value"], 0.003, delta=0.0002)

    def test_the_ring_goes_into_the_list_and_is_loaded(self):
        tool = next(t for t in self.app.tools_dict()["tools"] if 0.3 <= t["diameter"] <= 0.75 and t["profile"]["shape"] == "flat")
        for mm in (False, True):
            r = self.act("ring", opts={"tool": tool["tool"]}, mm=mm)
            self.assertTrue(r["ok"], r)
            info = self.app.program_dict(self.app.program_moves())
            self.assertIn("CHECK_RING", info["title"])
            self.assertAlmostEqual(info["workpiece"]["max"][0], 2.75 / 2, places=3)
            self.assertFalse(info["result"].get("errors"))
        self.assertIn("not in the tool table", self.act("ring", opts={"tool": 998})["message"])
        self.assertFalse(self.act("ring", opts={"tool": tool["tool"], "block": 2.5})["ok"])


if __name__ == "__main__":
    unittest.main()
