"""Zero with a touch probe (touch_probe.py): the cycles on a pretend machine that is stepped through, and the console's side of it on
the mock machine. On LinuxCNC's own motion they are tried by tests/linuxcnc/run-probe-check.sh."""
import dataclasses
import json
import math
import random
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import server
import pretend_block
import touch_probe as tp
from lcnc_backend import make_backend

from pretend_probe import touches  # noqa: E402

NGC = "G20 G17 G40 G90 G94\nG54\nT1 M6 G43 H1\nG0 X1 Y1\nG0 Z0.1\nG1 Z-0.1 F10\nT2 M6 G43 H2\nG0 X2 Y1\nG1 Z-0.2 F10\nM30\n"
BLOCK = {"min": [0, 0, -1], "max": [3, 2, 0]}


class Pretend:
    """A machine and a block: moves go in small steps and end where the tip touches, as G38.3 does."""
    STEP = 0.0004

    def __init__(self, at=(0, 0, 0), tip=0.25, box=((0, 0, -1), (3, 2, 0)), hole=None, boss=None, dead=False, dirt=0.0):
        self.at, self.r, self.box, self.hole, self.boss, self.dead = list(map(float, at)), tip / 2, box, hole, boss, dead
        self.moves, self.dirt, self.touches = [], dirt, 0

    def pos(self):
        return list(self.at)

    def limits(self):
        return {a: (-10.0, 10.0) for a in "XYZ"}

    def touching(self, at=None):
        if self.dead:
            return False
        (x0, y0, z0), (x1, y1, z1) = self.box
        hole, boss = self.hole or (0, 0, 0), self.boss or (0, 0, 0, 0)
        return touches(*(at or self.at), {"tip": 2 * self.r, "left": x0, "right": x1, "front": y0, "back": y1, "bottom": z0, "top": z1, "hole-x": hole[0], "hole-y": hole[1], "hole-d": hole[2],
                                          "boss-x": boss[0], "boss-y": boss[1], "boss-d": boss[2], "boss-top": boss[3]})

    def move(self, target, feed, guard):
        way = [target.get(a, self.at[i]) - self.at[i] for i, a in enumerate("XYZ")]
        self.moves.append((dict(target), feed, guard, math.hypot(*way)))
        if guard and self.touching():
            raise AssertionError("LinuxCNC would refuse it: the probe is on already")
        n = max(1, math.ceil(math.hypot(*way) / self.STEP))
        start = self.pos()
        for s in range(1, n + 1):
            self.at = [v + w * s / n for v, w in zip(start, way)]
            if guard and self.touching():
                self.touches += 1
                hit = self.pos()
                if self.touches % 2 == 0:
                    hit = [v + self.dirt for v in hit]
                return hit
        return None


def run(rig, **q):
    asked, why = tp.checked({"block": BLOCK, **q})
    assert asked, why
    return tp.Cycle(rig, rig.r * 2).run(asked), asked


class CycleTests(unittest.TestCase):
    def near(self, got, want, off=0.001):
        self.assertEqual(sorted(got), sorted(want))
        for a, v in want.items():
            self.assertAlmostEqual(got[a], v, delta=off, msg=a)

    def test_what_is_found(self):
        cases = [
            (dict(kind="top"), (1, 1, 0.4), {"Z": 0}),
            (dict(kind="edge", side="left"), (-0.5, 1, -0.3), {"X": 0}),
            (dict(kind="edge", side="back"), (1, 2.4, -0.3), {"Y": 2}),
            (dict(kind="corner", corner=["left", "front"]), (0.3, 0.4, 0.2), {"X": 0, "Y": 0, "Z": 0}),
            (dict(kind="corner", corner=["right", "back"]), (2.6, 1.9, 0.4), {"X": 3, "Y": 2, "Z": 0}),
            (dict(kind="middle"), (1.6, 0.9, 0.1), {"X": 1.5, "Y": 1, "Z": 0}),
            (dict(kind="middle", axes="Y"), (1.6, 0.9, 0.1), {"Y": 1, "Z": 0}),
        ]
        for q, at, want in cases:
            for tip in (0.06, 0.25):
                with self.subTest(q, tip=tip):
                    got, _ = run(Pretend(at, tip), **q)
                    self.near(got["at"], want)

    def test_a_hole_and_a_boss(self):
        got, q = run(Pretend((1.2, 0.8, -0.5), hole=(1.1, 0.9, 0.75)), kind="hole", dia=0.75, at=[0, 0])
        self.near(got["at"], {"X": 1.1, "Y": 0.9})
        self.near(got["wide"], {"round": 0.75}, 0.002)
        self.assertFalse(tp.sizes(q, got)[0]["off"])
        got, q = run(Pretend((1.5, 1.1, 0.7), boss=(1.4, 1.0, 0.8, 0.5)), kind="boss", dia=0.8, at=[1, 2], z=True)
        self.near(got["at"], {"X": 1.4, "Y": 1.0, "Z": 0.5})
        self.near(got["wide"], {"round": 0.8}, 0.002)
        self.assertEqual([round(v, 3) for _, v in tp.places(q, got).values()], [1, 2, 0])

    def test_only_short_steps_back_are_not_protected(self):
        for q, at in ((dict(kind="corner", corner=["left", "back"]), (0.3, 1.7, 0.2)), (dict(kind="middle"), (1.4, 1.1, 0.3)), (dict(kind="hole", dia=0.8), (1.0, 1.0, -0.4))):
            rig = Pretend(at, hole=(1, 1, 0.8) if q["kind"] == "hole" else None)
            run(rig, **q)
            self.assertTrue(all(way <= tp.BACK + 0.001 for _t, _f, guard, way in rig.moves if not guard), q)
            self.assertTrue(all(feed <= tp.GO and (guard or feed <= tp.FAST) for _t, feed, guard, _w in rig.moves), q)
            self.assertTrue(all(len(t) == 1 for t, *_ in rig.moves), "one axis at a time")
            self.assertFalse(rig.touching(), "it ends free")

    def test_what_ends_it(self):
        for name, rig, q, said in (
            ("nothing below", Pretend((1, 1, 2)), dict(kind="top"), "Nothing within 0.5 in below"),
            ("the wrong way", Pretend((3.4, 1, -0.3)), dict(kind="edge", side="left"), "Is it beside the left"),
            ("a broken cable", Pretend((0.3, 0.3, 0.2), dead=True), dict(kind="corner", corner=["left", "front"]), "Nothing within"),
            ("too far inside", Pretend((0.95, 0.95, 0.2)), dict(kind="corner", corner=["left", "front"]), "came down on something"),
            ("too near the edge", Pretend((0.01, 0.4, 0.2)), dict(kind="corner", corner=["left", "front"]), "too near to the left"),
            ("a clamp on the way", Pretend((0.4, 0.4, 0.2), boss=(-0.3, 0.4, 0.3, 0.8)), dict(kind="corner", corner=["left", "front"]), "on the way"),
            ("loose", Pretend((1, 1, 0.3), dirt=0.02), dict(kind="top"), "apart"),
            ("already on", Pretend((1, 1, -0.1)), dict(kind="top"), "already"),
            ("above the hole", Pretend((1, 1, 0.3), hole=(1, 1, 1)), dict(kind="hole", dia=1.0), "down in the hole"),
            ("the end of the travel", Pretend((-9.8, 0.4, 0.2), box=((-10, 0, -1), (-7, 2, 0))), dict(kind="corner", corner=["left", "front"]), "end of its travel"),
        ):
            with self.subTest(name):
                with self.assertRaises(tp.Halt) as e:
                    run(rig, **q)
                self.assertIn(said, str(e.exception))

    def test_a_plate_too_thin_for_the_ball_moves_nothing(self):
        rig = Pretend((1, 1, 0.2))
        with self.assertRaises(tp.Halt):
            run(rig, kind="middle", block={"min": [0, 0, -0.1], "max": [3, 2, 0]})
        self.assertEqual(rig.moves, [])

    def test_a_side_is_not_taken_from_the_edge_of_the_block(self):
        """the tip a little below the top meets the block's edge with its round underside: up to half its width too far in"""
        for tip in (0.06, 0.25, 0.5):
            for deep in (0.2, 0.6, 0.95, 1.02, 1.2, 3):                     # of half the tip
                rig = Pretend((-0.4, 1, -deep * tip / 2), tip)
                with self.subTest(tip=tip, deep=deep):
                    try:
                        got, _ = run(rig, kind="edge", side="left")
                    except tp.Halt as e:
                        self.assertIn("below the top of the block", str(e))
                        self.assertLess(-rig.pos()[2], tip / 2 + 0.04 + tp.HIGHER)
                    else:
                        self.assertAlmostEqual(got["at"]["X"], 0, delta=0.0008)
                    self.assertAlmostEqual(rig.pos()[0], -0.4, delta=1e-6)
        got, _ = run(Pretend((-0.4, 1, -0.195)), kind="edge", side="left")       # what the page asks for is enough
        self.near(got["at"], {"X": 0})

    def test_what_is_asked_wrongly(self):
        for q in ({}, {"kind": "x"}, {"kind": "edge"}, {"kind": "edge", "side": "up"}, {"kind": "corner", "corner": ["front", "left"]}, {"kind": "middle", "axes": "Z"}, {"kind": "hole"},
                  {"kind": "hole", "dia": float("nan")}, {"kind": "boss", "dia": 1, "at": [0]}, {"kind": "boss", "dia": True}, {"kind": "top", "down": -1}, {"kind": "top", "block": {"min": [0, 0, 0], "max": [1, 1]}},
                  {"kind": "corner", "corner": ["left", "front"], "block": None}):
            with self.subTest(q):
                self.assertIsNone(tp.checked({"block": BLOCK, **q})[0])

    def test_places_in_the_program(self):
        q, _ = tp.checked({"kind": "corner", "corner": ["right", "front"], "z": True, "block": {"min": [-1, -2, -1], "max": [2, 1, 0.05]}})
        self.assertEqual(tp.places(q, {"at": {"X": 7, "Y": 8, "Z": 9}}), {"X": (7, 2), "Y": (8, -2), "Z": (9, 0.05)})
        q["z"] = False
        self.assertEqual(list(tp.places(q, {"at": {"X": 7, "Y": 8, "Z": 9}})), ["X", "Y"])


class SimulatorTests(unittest.TestCase):
    def test_the_pretend_block_lies_where_the_find_wants_it(self):
        rnd = random.Random(5)
        for q in (dict(kind="top"), *(dict(kind="edge", side=s) for s in tp.SIDES), *(dict(kind="corner", corner=[a, b]) for a in ("left", "right") for b in ("front", "back")), dict(kind="middle"),
                  dict(kind="middle", axes="Y"), dict(kind="hole", dia=0.75), dict(kind="hole", dia=0.3), dict(kind="boss", dia=1.2)):
            for tip, at in ((0.25, (0, 0, 0)), (0.12, (3, -2, 1.5))):
                asked, _ = tp.checked({"block": BLOCK, **q})
                p = pretend_block.place(asked, tip, at, rnd.uniform)
                rig = Pretend(at, tip, ((p["left"], p["front"], p["bottom"]), (p["right"], p["back"], p["top"])), (p["hole_x"], p["hole_y"], p["hole_d"]) if p["hole_d"] else None,
                              (p["boss_x"], p["boss_y"], p["boss_d"], p["boss_top"]) if p["boss_d"] else None)
                with self.subTest(q, tip=tip):
                    got = tp.Cycle(rig, tip).run(asked)
                    real = {"left": p["left"], "right": p["right"], "front": p["front"], "back": p["back"]}
                    for a, (name, half) in {"X": ("left", "right"), "Y": ("front", "back")}.items():
                        if a in got["at"]:
                            want = {"hole": p["hole_" + a.lower()], "boss": p["boss_" + a.lower()], "middle": (real[name] + real[half]) / 2}.get(q["kind"])
                            side = q.get("side") or (q.get("corner") or [name, name])["XY".index(a)]
                            self.assertAlmostEqual(got["at"][a], real[side] if want is None else want, delta=0.001)
                    self.assertFalse(any(s["off"] for s in tp.sizes(asked, got)))


class ConsoleTests(unittest.TestCase):
    """The console takes the mock for a real machine; a pretend rig moves."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        for obj, name in ((tp, "PROBE_FILE"), (server, "LENGTHS_FILE"), (server, "ZEROS_FILE")):
            p = mock.patch.object(obj, name, Path(self.tmp.name) / f"{name}.json")
            p.start()
            self.addCleanup(p.stop)
        self.be = make_backend(demo=True)
        self.app = server.WebConsole(self.be)
        self.addCleanup(self.app.stop)
        self.be.machine_on(True)
        self.be.home_all()
        self.assertTrue(self.be.load_program_text(NGC, name="TWO.ngc")[0])
        self.app.core.set_test_mode("TM0")
        end = time.monotonic() + 5
        while not self.be.poll().all_homed and time.monotonic() < end:
            time.sleep(0.02)
        self.on = False
        real = self.be.poll
        self.be.poll = lambda: dataclasses.replace(real(), backend_name="linuxcnc", probe_on=self.on)
        self.rig = Pretend((0.3, 0.3, 0.2))
        test = self

        class Fake:
            connected = staticmethod(lambda: test.wired)

            def __new__(cls, _backend, stopped):
                r = test.rig
                r.why_not, r.stopped = (lambda: ""), stopped
                r.abort, r.restore, r.feed = (lambda: None), (lambda *_a: None), (lambda: 0.0)
                return r
        self.wired = True
        self.app.probe.rig_of = Fake

    def act(self, do, **q):
        return self.app.setup_action({"action": "probe", "do": do, **q})

    def state(self):
        return self.app.state_dict(self.be.poll())["probe"]

    def tick(self):
        self.app.probe.tick(self.be.poll())

    def ready(self):
        self.assertTrue(self.act("settings", tool=99, tip=0.25)["ok"])
        r = self.act("in")
        self.assertTrue(r["ok"], r["message"])
        self.on = True
        self.tick()
        self.on = False
        self.tick()
        self.assertTrue(self.state()["tested"])

    def ended(self):
        end = time.monotonic() + 20
        while (self.app.probe.busy or not self.app.probe.done) and time.monotonic() < end:
            time.sleep(0.01)
        return self.state()["done"]

    def test_the_mock_says_that_it_needs_a_machine(self):
        app = server.WebConsole(make_backend(demo=True))
        try:
            st = app.backend.poll()
            self.assertFalse(app.state_dict(st)["probe"]["can"])
            self.assertIn("needs a machine", app.setup_action({"action": "probe", "do": "start", "kind": "top"})["message"])
        finally:
            app.stop()

    def test_the_whole_way(self):
        self.assertIn("cutter of this program", self.act("settings", tool=2, tip=0.25)["message"])
        self.assertIn("something else", self.act("settings", tool=3, tip=0.25)["message"])
        self.assertIn("not in the spindle", self.act("start", kind="top")["message"])
        self.ready()
        self.assertEqual(json.loads(tp.PROBE_FILE.read_text()), {"tool": 99, "tip": 0.25})
        row = next(t for t in self.app.tools_dict()["tools"] if t["tool"] == 99)
        self.assertEqual((row["diameter"], row["comment"]), (0.25, "touch probe"))
        before = self.be.poll().g5x_offset
        r = self.act("start", kind="corner", corner=["left", "front"], z=True, block=BLOCK, version=self.be.program_version())
        self.assertTrue(r["ok"], r["message"])
        done = self.ended()
        self.assertTrue(done["ok"], done)
        self.assertEqual((done["axes"], done["index"]), ("XYZ", 1))
        now = self.be.poll().g5x_offset
        self.assertNotEqual(before, now)
        length = self.app._table_z()[99]
        for got, want in zip(now, (0, 0, -length)):
            self.assertAlmostEqual(got, want, delta=0.001)
        # Z belongs to the probe: no cutter's length is known against it, and both are asked for
        self.assertEqual(self.app.state_dict(self.be.poll())["lengths"]["known"], [])
        self.assertIn("T1, T2", self.state()["z"])
        self.assertFalse(self.state()["z_good"])
        k = self.app._tool_lengths(self.be.poll())
        self.assertTrue(k.known(99, length, self.app._z_zero(self.be.poll())))

    def test_a_new_tip_ends_the_lengths_that_were_known_against_the_old_one(self):
        self.ready()
        self.app.setup_action({"action": "tool_holders", "on": True})
        self.rig = Pretend((1, 1, 0.3))
        self.assertTrue(self.act("start", kind="top", block=BLOCK)["ok"])
        self.assertTrue(self.ended()["ok"])
        self.assertTrue(self.state()["z_set"])
        self.assertTrue(self.app.setup_action({"action": "tool_measure", "tool": 1, "at": 0})["ok"])
        self.assertTrue(self.app.setup_action({"action": "tool_measure", "tool": 2, "at": 0})["ok"])
        self.act("in")
        self.assertTrue(self.state()["z_good"])
        for tip in (0.25, 0.125):                                                        # of the same size, too
            self.assertTrue(self.act("settings", tool=99, tip=tip)["ok"])
            self.assertFalse(self.state()["z_good"])
            self.assertIn("T1, T2", self.state()["z"])
            self.assertEqual(next(t["diameter"] for t in self.app.tools_dict()["tools"] if t["tool"] == 99), tip)
        self.assertTrue(self.app.setup_action({"action": "set_offset", "index": 1, "mode": "origin", "z": 1})["ok"])
        self.assertFalse(self.state()["z_set"])

    def test_a_typed_line_does_not_start_the_spindle_with_the_probe_in_it(self):
        self.ready()
        for cmd, may in (("M3 S500", False), ("S500 m03", False), ("G0 X1 M4", False), ("G0 X1 (M3)", True), ("M30", True), ("G0 X0", True)):
            r = self.app.mdi_action({"action": "run", "cmd": cmd})
            self.assertEqual("the probe" not in r["message"], may, (cmd, r["message"]))
        self.be.tool_in(1, 1)
        self.assertNotIn("the probe", self.app.mdi_action({"action": "run", "cmd": "M3 S500"})["message"])

    def test_nothing_is_set_when_it_does_not_end_well(self):
        self.ready()
        before = self.be.poll().g5x_offset
        self.rig = Pretend((1, 1, 3))
        self.assertTrue(self.act("start", kind="top", block=BLOCK)["ok"])
        done = self.ended()
        self.assertFalse(done["ok"])
        self.assertIn("Nothing was changed", done["text"])
        self.rig = Pretend((1.5, 1, 0.2), box=((0, 0, -1), (2.8, 2, 0)))                # not the block that was planned
        self.assertTrue(self.act("start", kind="middle", axes="X", block=BLOCK)["ok"])
        self.assertFalse(self.ended()["ok"])
        self.assertIn("2.8 in, 3 in was planned", self.state()["ask"])
        self.assertEqual(self.be.poll().g5x_offset, before)
        self.assertTrue(self.act("drop")["ok"])
        self.assertFalse(self.act("take")["ok"])
        self.assertEqual(self.be.poll().g5x_offset, before)
        self.rig = Pretend((1, 1, 0.3))
        with mock.patch.object(self.app.probe, "_zero", side_effect=OSError("disk")), mock.patch.object(tp.sys, "stderr"):
            self.assertTrue(self.act("start", kind="top", block=BLOCK)["ok"])
            self.assertIn("was not set", self.ended()["text"])
        self.assertFalse(self.app.probe.busy)                                            # it can be used again
        self.assertFalse(self.be.probing)

    def test_what_is_refused_before_anything_moves(self):
        self.ready()
        go = lambda **q: self.act("start", **{"kind": "top", "block": BLOCK, **q})  # noqa: E731
        self.assertIn("changed", go(version=-5)["message"])
        self.wired = False
        self.assertIn("motion.probe-input", go()["message"])
        self.wired, self.on = True, True
        self.assertIn("already", go()["message"])
        self.on = False
        with mock.patch.object(self.app.probe, "seen", False):
            self.assertIn("finger", go()["message"])
        self.be.set_spindle(selector="CW")
        self.assertIn("spindle", go()["message"].lower())
        self.be.set_spindle(selector="OFF")
        self.assertIn("same tool", go(index=2)["message"])                                # G54's Z was not set with the probe
        self.assertTrue(self.be.load_program_text(NGC.replace(" G43 H1", "").replace(" G43 H2", ""), name="NONE.ngc")[0])
        self.assertIn("no tool lengths", go()["message"])
        self.assertTrue(self.be.load_program_text(NGC.replace("G54", "G55"), name="G55.ngc")[0])
        self.assertIn("G55", go()["message"])
        self.be.set_estop(True)
        self.assertIn("E-STOP", go()["message"])
        self.assertEqual(self.rig.moves, [])

    def test_every_stop_reaches_it_but_not_a_jog_button_let_go(self):
        p = self.app.probe
        for act, stops in ((lambda: self.app.command("motion_stop"), True), (lambda: self.app.command("reset"), True), (lambda: self.app.command("estop"), True),
                           (lambda: self.app.jog_action({"action": "cont_stop"}), True), (lambda: self.app.jog_action({"action": "cont_stop", "axis": 0}), False), (lambda: self.act("stop"), True)):
            p.stopped = threading.Event()
            act()
            self.assertEqual(p.stopped.is_set(), stops)

    def test_what_was_measured_does_not_outlive_a_new_home_or_program(self):
        self.ready()
        for change in (lambda: self.app.command("home", True), lambda: self.be.load_program_text(NGC.replace("X2", "X3"), name="TWO.ngc")):
            self.rig = Pretend((1.5, 1, 0.2), box=((0, 0, -1), (2.8, 2, 0)))
            r = self.act("start", kind="middle", axes="X", block=BLOCK)
            self.assertTrue(r["ok"], r["message"])
            self.ended()
            self.assertTrue(self.state()["ask"])
            before = self.be.poll().g5x_offset
            change()
            end = time.monotonic() + 5
            while not self.be.poll().all_homed and time.monotonic() < end:
                time.sleep(0.02)
            self.assertFalse(self.act("take")["ok"])
            self.assertEqual(self.be.poll().g5x_offset, before)

    def test_the_spindle_does_not_turn_with_the_probe_in_it(self):
        self.ready()
        self.assertIn("probe", self.app.jog_action({"action": "spindle", "dir": "CW"})["message"])
        self.assertEqual(self.app.probe.hinders(self.be.poll()), "")                       # its first line that does anything is a tool change
        for early in ("S500 M3\nT1 M6", "G0 X1\nT1 M6"):
            self.assertTrue(self.be.load_program_text(NGC.replace("T1 M6", early), name="EARLY.ngc")[0])
            r = self.app.command("cycle_start", {"prog_version": self.be.program_version()})
            self.assertFalse(r["ok"])
            self.assertIn("put the cutter in first", r["message"])
        # begun at a later tool it goes down to the piece before its tool change
        self.assertTrue(self.be.load_program_text(NGC.replace("T2 M6", "\n" * 8 + "T2 M6"), name="TWO.ngc")[0])
        stop = self.app._program_stops(self.be.program_info())[1]
        self.assertEqual((stop["tool"], stop["why"]), (2, ""))
        r = self.app.command("cycle_start", {"prog_version": self.be.program_version(), "from": stop["line"]})
        self.assertFalse(r["ok"])
        self.assertIn("the probe, is in the spindle", r["message"])
        self.be.tool_in(1, 1)
        self.assertEqual(self.app.probe.hinders(self.be.poll()), "")
        self.assertTrue(self.app.command("cycle_start", {"prog_version": self.be.program_version(), "from": stop["line"]})["ok"])

    def test_another_tool_needs_the_finger_again(self):
        self.ready()
        self.be.tool_in(1, 1)
        self.tick()
        self.assertFalse(self.app.probe.seen)
        self.assertFalse(self.state()["in"])


if __name__ == "__main__":
    unittest.main()
