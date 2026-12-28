"""Lengths on a tool setter (tool_setter.py): the cycle on a pretend machine, where every tool really has a length that the console is never
told, and the console's side of it on the mock machine. On LinuxCNC's own motion: tests/linuxcnc/run-probe-check.sh setter."""
import dataclasses
import json
import math
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import server
import tool_setter as ts
import touch_moves as tm
import touch_probe as tp
from lcnc_backend import make_backend

from pretend_probe import on_setter  # noqa: E402

TOOLS = {1: 2.0, 2: 3.1234, 3: 1.4321, 4: 2.75, 5: 2.2222, 7: 3.4567}               # how far each really hangs below the nose
NGC = "G20 G17 G40 G90 G94\nG54\nT1 M6 G43 H1\nG0 X1 Y1\nG0 Z0.1\nG1 Z-0.1 F10\n" + "".join(f"T{t} M6 G43 H{t}\nG0 X2 Y1\nG1 Z-0.2 F10\nG0 Z1\n" + "\n" * 8 for t in (2, 3, 4, 5, 7)) + "M30\n"
X, Y, H, S = 5.0, -3.0, -6.0, -7.5              # the setter's middle, its top, and the block's top, as heights of the machine
TOP = 9.99                                      # the end of Z's way up


class Machine:
    """The nose at `at`, a tool in it that hangs `long` below it, a setter. Moves go in small steps and end where it touches."""
    STEP = 0.0005

    def __init__(self, at=(0.0, 0.0, 0.0), long=2.0, ring=0.0, d=1.0):
        self.at, self.long, self.ring, self.d, self.h, self.x, self.y = list(at), long, ring, d, H, X, Y
        self.dead = self.stuck = False
        self.moves, self.after, self.limit = [], None, 10.0

    def pos(self):
        return list(self.at)

    def limits(self):
        return {a: (-self.limit, self.limit) for a in "XYZ"}

    def touching(self):
        return self.stuck or (not self.dead and on_setter(*self.at, {"setter-x": self.x, "setter-y": self.y, "setter-d": self.d, "setter-top": self.h, "tool-long": self.long, "tool-ring": self.ring}))

    def move(self, target, feed, guard):
        way = [target.get(a, self.at[i]) - self.at[i] for i, a in enumerate("XYZ")]
        self.moves.append((dict(target), feed, guard, math.hypot(*way)))
        if self.after and len(self.moves) >= self.after[0]:
            self.after[1]()
        if guard and self.touching():
            raise AssertionError("LinuxCNC would refuse it: the input is on already")
        n, start = max(1, math.ceil(math.hypot(*way) / self.STEP)), self.pos()
        for s in range(1, n + 1):
            self.at = [v + w * s / n for v, w in zip(start, way)]
            if guard and self.touching():
                return self.pos()
        return None


class HowTests(unittest.TestCase):
    def test_where_each_tool_touches(self):
        for words, dia, d, want, off in (
            ("1/4 end mill, carbide", 0.25, 1, "mid", 0), ("[BALL] 1 1/2 ball end mill", 1.5, 0.5, "mid", 0), ("[DRILL 118] 1 in drill", 1.0, 0.5, "mid", 0), ("[CHAMFER 90] 1 in spot drill", 1.0, 0.5, "mid", 0),
            ("[CHAMFER 90 T0.6] chamfer mill", 1.0, 0.5, "hand", 0), ("3/8-16 tap", 0.375, 1, "mid", 0), ("3/4-10 tap", 0.75, 0.5, "hand", 0), ("3/4 reamer", 0.75, 0.5, "hand", 0),
            ("2 in face mill, 4 inserts", 2.0, 1, "side", 0.97), ("1 in end mill", 1.0, 1, "side", 0.47), ("0.9 end mill", 0.9, 1, "mid", 0), ("[BULL R0.25] 2 in end mill", 2.0, 1, "side", 0.75),
            ("[TSLOT H0.2 N0.4] T-slot cutter", 1.25, 1, "side", 0.595), ("[TSLOT H0.1 N0.5] 3 in slitting saw", 3, 6, "hand", 0), ("fly cutter", 2, 6, "hand", 0), ("boring head", 1, 6, "hand", 0), ("edge finder", 0.2, 6, "hand", 0),
            ("1/2 counterbore", 0.5, 1, "hand", 0), ("corner rounding end mill, R0.125", 0.5, 1, "hand", 0), ("1 1/2 indexable drill", 1.5, 1, "hand", 0), ("end mill", 0, 1, "hand", 0),
        ):
            with self.subTest(words):
                way, beside, why = ts.how(words, dia, d)
                self.assertEqual((way, bool(why)), (want, want == "hand"))
                self.assertAlmostEqual(beside, off)

    def test_the_rim_is_over_the_setter_and_not_the_hollow_middle(self):
        for dia, d in ((1.0, 1.0), (2.0, 1.0), (3.0, 0.5), (6.0, 0.75), (0.5, 0.5)):
            off = ts.how("end mill", dia, d)[1]
            self.assertLess(abs(off - dia / 2), d / 2)
        rig = Machine((X, Y, 0), 2.0, ring=2.0)                       # what would come out with its middle
        self.assertGreater(abs(ts.Cycle(rig).down(H + 2.0) - (H + 2.0)), 0.03)


class CycleTests(unittest.TestCase):
    def down(self, rig, last=None):
        return ts.Cycle(rig).down(last)

    def test_it_finds_the_top_from_every_start(self):
        for long in TOOLS.values():
            for last, z in ((None, 0.4), (0.0, 5), (0.2, 5), (-0.25, 5), (0.0, 0.1), (-1.0, 5), (0.0, 0.31)):
                rig = Machine((X + 0.1, Y, H + long + z), long)
                got = self.down(rig, None if last is None else H + long + last)
                self.assertAlmostEqual(got, H + long, delta=0.001, msg=(long, last, z))
                self.assertFalse(rig.touching())
                self.assertTrue(all(guard or (way <= tm.BACK + 0.001 and feed <= tm.FAST) for _t, feed, guard, way in rig.moves))
                self.assertTrue(all(f <= tm.GO for t, f, _g, _w in rig.moves if "Z" in t))

    def test_it_never_goes_further_down_than_it_may(self):
        rig = Machine((X, Y, H + 2 + 5), 2.0)
        rig.dead = True                                                # the switch fails after the finger test
        with self.assertRaises(ts.Missed):
            self.down(rig, H + 2)
        self.assertGreaterEqual(min(t["Z"] for t, *_ in rig.moves), H + 2 - ts.NEAR - 1e-9)
        rig = Machine((X, Y, H + 2 + 0.4), 2.0)
        rig.dead = True
        with self.assertRaises(ts.Missed):
            self.down(rig)
        self.assertGreaterEqual(min(t["Z"] for t, *_ in rig.moves), H + 2 + 0.4 - ts.LOOK - 1e-9)
        self.assertAlmostEqual(rig.at[2], H + 2.4)                     # back where it began

    def test_across_only_at_the_top(self):
        rig = Machine((0, 0, 1), 2.0)
        with self.assertRaisesRegex(tm.Halt, "not at the top"):
            ts.Cycle(rig).over(X, Y)
        self.assertEqual(rig.moves, [])
        c = ts.Cycle(rig)
        c.up()
        c.over(X, Y)
        self.assertEqual(rig.at, [X, Y, TOP])
        self.assertTrue(all(len(t) == 1 and guard for t, _f, guard, _w in rig.moves))
        with self.assertRaisesRegex(tm.Halt, "past the end of its travel.*setter further in"):
            c.over(9.999, Y)

    def test_a_switch_that_stays_on(self):
        rig = Machine((X, Y, H + 2.3), 2.0)
        rig.after = (2, lambda: setattr(rig, "stuck", True))           # from its step back on
        with self.assertRaisesRegex(tm.Halt, "The setter still says"):
            self.down(rig)


class ConsoleTests(unittest.TestCase):
    """The console takes the mock for a real machine; the pretend one above moves, and the mock's place follows it."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        for obj, name in ((ts, "SETTER_FILE"), (tp, "PROBE_FILE"), (server, "LENGTHS_FILE"), (server, "ZEROS_FILE")):
            p = mock.patch.object(obj, name, Path(self.tmp.name) / f"{name}.json")
            p.start()
            self.addCleanup(p.stop)
        self.be = make_backend(demo=True)
        self.app = server.WebConsole(self.be)
        self.addCleanup(self.app.stop)
        self.be.machine_on(True)
        self.be.home_all()
        self.assertTrue(self.be.load_program_text(NGC, name="SIX.ngc")[0])
        self.app.core.set_test_mode("TM0")
        end = time.monotonic() + 5
        while not self.be.poll().all_homed and time.monotonic() < end:
            time.sleep(0.02)
        self.rig, self.finger, self.lost = Machine(), False, False
        real, move, test = self.be.poll, self.rig.move, self

        def poll():
            self.be._state.pos_mach = tuple(test.rig.at)
            s = dataclasses.replace(real(), backend_name="linuxcnc", probe_on=test.finger, pos_mach=tuple(test.rig.at))
            return dataclasses.replace(s, homed=[False, False, False], all_homed=False) if test.lost else s
        self.be.poll = poll

        class Fake:
            connected = staticmethod(lambda: test.wired)

            def __new__(cls, _backend, stopped):
                r = test.rig

                def step(*a, **k):
                    if stopped.is_set():
                        raise tm.Halt("Stopped")
                    return move(*a, **k)
                r.why_not, r.stopped, r.move = (lambda: ""), stopped, step
                r.abort, r.restore, r.feed = (lambda: None), (lambda *_a: None), (lambda: 0.0)
                return r
        self.wired = True
        self.app.setter.rig_of = Fake
        self.app.setter._limit = (10.0, math.inf)

    # ---- the operator
    def act(self, do, **q):
        return self.app.setup_action({"action": "setter", "do": do, **q})

    def state(self):
        return self.app.state_dict(self.be.poll())["setter"]

    def pressed(self):
        for self.finger in (True, False):
            self.app.setter.tick(self.be.poll())
        self.assertTrue(self.state()["tested"])

    def put(self, tool, real=None):
        """another tool is in the spindle, in truth"""
        self.rig.long, self.rig.ring = real or TOOLS[tool], 0.0

    def ended(self):
        end = time.monotonic() + 30
        while (self.app.setter.busy or not self.app.setter.done) and time.monotonic() < end:
            time.sleep(0.005)
        return self.state()["done"]

    def go(self, tool, what="length", **q):
        r = self.act("start", tool=tool, what=what, way=q.pop("way", self.state()["tools"].get(str(tool), {}).get("next")), version=self.be.program_version(), **q)
        return self.ended() if r["ok"] else {"ok": False, "text": r["message"], "refused": True}

    def measure(self, tool, what="length", **q):
        """as the page leads through it: up, across, jogged near, down"""
        ways = []
        for _ in range(5):
            way = self.state()["tools"].get(str(tool), {}).get("next") or "all"
            if way == "down" and self.rig.at[2] > H + self.rig.long + 0.45 and str(tool) not in self.app.setter.settings()["last"]:
                self.rig.at[2] = H + self.rig.long + 0.4               # by hand
            ways.append(way)
            done = self.go(tool, what, way=way, **q)
            if not done["ok"] or way in ("down", "all"):
                return done, ways
        self.fail(ways)

    def zero(self, tool=1):
        """by hand: the tool touches the block's top"""
        self.put(tool)
        self.rig.at = [0.0, 0.0, S + self.rig.long]
        r = self.app.setup_action({"action": "tool_zero", "tool": tool})
        self.assertTrue(r["ok"], r["message"])

    def place(self, **q):
        self.assertTrue(self.act("settings", kind="fixed", d=1.0, **q)["ok"])
        self.rig.at = [X, Y, H + self.rig.long + 0.3]
        r = self.act("here")
        self.assertTrue(r["ok"], r["message"])
        self.pressed()

    def is_right(self, tool, real=None, surface=S):
        """where the control shows Z 0 with this tool, its point is at the block's top"""
        nose = self.be.poll().g5x_offset[2] + self.app._table_z()[tool]
        self.assertAlmostEqual(nose - (real or TOOLS[tool]), surface, delta=0.001, msg=f"T{tool}")

    def known(self):
        return self.app.state_dict(self.be.poll())["lengths"]["known"]

    # ---- the tests
    def test_every_tool_of_a_program_comes_out_right(self):
        for holders in (False, True):
            with self.subTest(holders=holders):
                self.app.setup_action({"action": "tool_holders", "on": holders})
                self.zero()
                self.place()
                self.assertFalse(self.state()["tied"])
                done, _ = self.measure(1, "tie")
                self.assertTrue(done["ok"], done)
                self.assertTrue(self.state()["tied"])
                for tool in (2, 3, 4, 5, 7):
                    self.put(tool)
                    done, ways = self.measure(tool)
                    self.assertTrue(done["ok"], done)
                    self.assertEqual(ways, ["down"])                    # (it stands over the setter still, at the top: jogged down)
                    self.is_right(tool)
                    self.assertAlmostEqual(self.rig.at[2], TOP, delta=0.001)
                    self.assertEqual(self.known(), [1, 2, 3, 4, 5, 7][:self.known().index(tool) + 1] if holders else [tool])
                # and once more, now that it was there: all of it with one press
                self.put(3)
                done, ways = self.measure(3)
                self.assertEqual((done["ok"], ways), (True, ["all"]))
                self.is_right(3)

    def test_the_next_block(self):
        """zero set with a tool of the set: the setter's number holds. With one nothing is known of: it does not."""
        self.app.setup_action({"action": "tool_holders", "on": True})
        self.zero()
        self.place()
        self.measure(1, "tie")
        global S
        was = S
        try:
            S = was + 0.7
            self.zero()
            self.assertTrue(self.state()["tied"])
            self.put(4)
            self.assertTrue(self.measure(4)[0]["ok"])
            self.is_right(4, surface=S)
            S = was - 0.3
            self.zero(5)                                                # never measured in this set
            self.assertFalse(self.state()["tied"])
            self.put(2)
            self.assertIn("not tied", self.go(2, way="up")["text"])
            self.put(5)
            self.assertTrue(self.measure(5, "tie")[0]["ok"])
            self.put(2)
            self.assertTrue(self.measure(2)[0]["ok"])
            self.is_right(2, surface=S)
        finally:
            S = was

    def test_a_length_on_somebodys_word_ties_nothing(self):
        self.app.setup_action({"action": "tool_holders", "on": True})
        self.zero()
        self.place()
        self.put(4)
        self.assertTrue(self.app.setup_action({"action": "tool_trust", "tool": 4})["ok"])
        self.assertIn(4, self.known())
        self.assertFalse(self.state()["tools"]["4"]["ties"])
        self.assertIn("not measured", self.go(4, "tie")["text"])
        self.app.setup_action({"action": "tool_measure", "tool": 1, "at": 0})
        self.put(1)
        self.assertTrue(self.measure(1, "tie")[0]["ok"])
        # the zero is set with the one that was believed: from now on all counts from it, and the setter's number does not
        self.assertTrue(self.state()["tied"])
        self.zero(4)
        self.assertFalse(self.state()["tied"])

    def test_a_tool_that_was_out_of_its_holder_needs_more_room(self):
        """it may stick out more than the last time: what is only a little higher than the setter does not go there by itself"""
        for holders, room, way in ((True, 1.0, "all"), (False, 1.0, "up"), (False, 2.5, "all"), (True, 0.3, "up"), (True, 0.05, "hand"), (False, 0.05, "up")):
            with self.subTest(holders=holders, room=room):
                self.app.setup_action({"action": "tool_holders", "on": holders})
                self.zero()
                self.place()
                self.measure(1, "tie")
                self.rig.at = [0.0, 0.0, 0.0]
                self.app.setter._set["last"] = {"3": TOP - room}
                self.assertEqual(self.state()["tools"]["3"]["next"], way)
                self.app.setup_action({"action": "tool_forget", "tool": 3})                 # another cutter: nothing is known of it
                self.assertEqual((self.state()["tools"]["3"]["next"], self.app.setter.settings()["last"]), ("up", {}))

    def test_a_zero_or_home_that_nobody_knows_ends_it(self):
        self.zero()
        self.place()
        self.measure(1, "tie")
        self.app.setup_action({"action": "set_offset", "index": 1, "mode": "origin", "z": 1})
        self.assertFalse(self.state()["tied"])
        self.zero()
        self.measure(1, "tie")
        self.assertTrue(self.state()["tied"])
        self.lost = True
        self.assertFalse(self.be.poll().all_homed)
        self.app.setter.tick(self.be.poll())
        self.state()
        self.lost = False
        s = self.state()
        self.assertEqual((s["tied"], s["fresh"]), (False, False))
        # after the new home the setter's place is a bit off: it is jogged to its middle, and that is kept
        self.zero()
        self.rig.x, self.rig.h = X + 0.2, H + 0.15
        done, ways = None, []
        for _ in range(3):
            way = self.state()["tools"]["1"]["next"]
            ways.append(way)
            if way == "down":
                self.rig.at = [X + 0.2, Y, self.rig.h + 2.0 + 0.3]
            done = self.go(1, "tie", way=way)
        self.assertEqual(ways, ["up", "over", "down"])
        self.assertTrue(done["ok"], done)
        self.assertAlmostEqual(self.app.setter.settings()["x"], X + 0.2, places=4)
        self.put(3)
        self.rig.at = [0, 0, 3]
        self.assertTrue(all(self.go(3)["ok"] for _ in range(2)))
        self.rig.at[2] = self.rig.h + TOOLS[3] + 0.2
        self.assertTrue(self.go(3)["ok"])
        self.is_right(3)

    def test_homed_again_by_the_console(self):
        self.zero()
        self.place()
        self.measure(1, "tie")
        end = time.monotonic() + 5
        while self.app._home_block_reason(self.be.poll()) and time.monotonic() < end:         # (not while it moves still)
            time.sleep(0.02)
        self.assertTrue(self.app.command("home", True)["ok"])
        end = time.monotonic() + 5
        while not self.be.poll().all_homed and time.monotonic() < end:
            time.sleep(0.02)
        s = self.state()
        self.assertEqual((s["tied"], s["fresh"], self.known()), (False, False, []))

    def test_is_it_still_as_long(self):
        self.app.setup_action({"action": "tool_holders", "on": True})
        self.zero()
        self.place()
        self.measure(1, "tie")
        self.put(4)
        self.measure(4)
        z = self.app._table_z()[4]
        done, ways = self.measure(4, "check")
        self.assertEqual((done["ok"], ways), (True, ["all"]))
        self.assertIn("as long as before", done["text"])
        self.put(4, 2.75 - 0.003)
        self.assertTrue(self.measure(4, "check")[0]["ok"])
        for off, said in ((-0.03, "broken or worn"), (0.02, "chip"), (-1.0, "more than 0.3 in shorter")):
            with self.subTest(off):
                self.put(4)
                self.assertTrue(self.measure(4)[0]["ok"])
                self.put(4, 2.75 + off)
                done, _ = self.measure(4, "check")
                self.assertFalse(done["ok"])
                self.assertIn(said, done["text"])
                self.assertIn("counts no more", done["text"])
                self.assertNotIn(4, self.known())
                self.assertAlmostEqual(self.app._table_z()[4], z, delta=0.001)
                self.assertIn("not known", self.go(4, "check", way=self.state()["tools"]["4"]["next"])["text"])
        # broken off: it is brought near by hand, and is right again
        self.assertNotEqual(self.state()["tools"]["4"]["next"], "all")
        self.rig.at = [X, Y, H + 1.75 + 0.3]
        done = self.go(4)
        self.assertTrue(done["ok"], done)
        self.is_right(4, 1.75)

    def test_much_longer_is_asked_and_not_set(self):
        self.zero()
        self.place()
        self.measure(1, "tie")
        self.put(3)
        self.measure(3)
        self.put(3, 2.9)
        before = self.app._table_z()[3]
        done, _ = self.measure(3)
        self.assertFalse(done["ok"])
        self.assertIn("longer than the last time", self.state()["ask"])
        self.assertEqual(self.app._table_z()[3], before)
        self.assertTrue(self.act("drop")["ok"])
        self.assertFalse(self.act("take")["ok"])
        self.measure(3)
        r = self.act("take")
        self.assertTrue(r["ok"], r["message"])
        self.is_right(3, 2.9)

    def test_a_wide_cutter_touches_with_a_tooth_at_its_rim(self):
        r = self.app.tools_action({"action": "add", "tool": 40, "pocket": 40, "diameter": 2.0, "z_offset": 0, "comment": "2 in face mill"})
        self.assertTrue(r["ok"], r["message"])
        self.assertTrue(self.be.load_program_text(NGC.replace("T7 M6 G43 H7", "T40 M6 G43 H40"), name="SIX.ngc")[0])
        for side, (sx, sy) in ts.SIDES.items():
            with self.subTest(side):
                self.zero()
                self.place(side=side)
                self.measure(1, "tie")
                self.rig.long, self.rig.ring = 1.85, 2.0
                self.assertEqual(self.state()["tools"]["40"]["how"], "side")
                self.rig.at[2] = 3.0
                for way in ("up", "over"):
                    done = self.go(40, way=way)
                    self.assertTrue(done["ok"], done)
                self.assertAlmostEqual(self.rig.at[0], X + sx * 0.97, places=4)
                self.assertAlmostEqual(self.rig.at[1], Y + sy * 0.97, places=4)
                self.rig.at[2] = H + 1.85 + 0.3
                self.assertIn("one of its teeth", self.go(40)["text"])
                done = self.go(40, tooth=True)
                self.assertTrue(done["ok"], done)
                self.is_right(40, 1.85)

    def test_a_loose_plate(self):
        self.assertTrue(self.act("settings", kind="plate", d=1.5, thick=0.5)["ok"])
        self.assertIn("no place", self.act("here")["message"])
        self.rig.x, self.rig.y, self.rig.h, self.rig.d = 1.0, 1.0, S + 0.5, 1.5             # on the block's top
        self.put(1)
        self.rig.at = [1.0, 1.0, S + 0.5 + 2.0 + 0.3]
        self.pressed()
        done = self.go(1, "zero", at=0)
        self.assertTrue(done["ok"], done)
        self.assertEqual((done["axes"], done["index"]), ("Z", 1))
        self.is_right(1)
        self.assertEqual(self.known(), [1])
        self.put(2)
        self.rig.at[2] = S + 0.5 + self.rig.long + 0.2
        self.assertIn("Touch the tool with the plate", self.go(2)["text"])                  # the wire is clipped to another tool
        self.pressed()
        done = self.go(2)
        self.assertTrue(done["ok"], done)
        self.assertIn("Take the plate away", done["text"])
        self.is_right(2)
        self.rig.h = S - 0.25 + 0.5                                                         # on a step that is 0.25 below the top
        self.rig.at[2] = self.rig.h + self.rig.long + 0.2
        self.pressed()
        self.assertTrue(self.go(2, at=-0.25)["ok"])
        self.is_right(2)
        self.assertIn("fixed on the table", self.go(2, "tie")["text"])
        # nothing starts while it lies there with its clip on the tool
        start = lambda: self.app.command("cycle_start", {"prog_version": self.be.program_version()})["message"]  # noqa: E731
        self.assertTrue(self.state()["left"])
        self.assertIn("plate is still on the block", start())
        self.assertIn("plate is still on the block", self.app.jog_action({"action": "spindle", "dir": "CW"})["message"])
        self.assertIn("plate is still on the block", self.app.mdi_action({"action": "run", "cmd": "M3 S500"})["message"])
        self.assertNotIn("plate", self.app.mdi_action({"action": "run", "cmd": "G0 X0 (M3)"})["message"])
        self.assertTrue(self.act("away")["ok"])
        self.assertNotIn("plate", start())

    def test_what_ends_it_leaves_everything_as_it_was(self):
        self.zero()
        self.place()
        self.measure(1, "tie")
        self.put(3)
        self.measure(3)
        for name, spoil, said, late in (("a stop", lambda: self.app.setter.stop(), "Stopped", 4), ("the switch hangs", lambda: setattr(self.rig, "stuck", True), "still says", 6),
                                  ("the wire breaks", lambda: setattr(self.rig, "dead", True), "Is the tool shorter now, or broken", 4)):
            with self.subTest(name):
                self.rig.moves, self.rig.dead, self.rig.stuck = [], False, False
                self.rig.after = (late, spoil)
                before = (self.app._table_z(), self.be.poll().g5x_offset, self.known())
                done = self.go(3, way="all")
                self.rig.after, self.rig.stuck = None, False
                self.assertFalse(done["ok"])
                self.assertIn(said, done["text"])
                self.assertIn("Nothing was changed", done["text"])
                self.assertEqual((self.app._table_z(), self.be.poll().g5x_offset, self.known()), before)
                self.assertFalse(self.be.probing)
                self.rig.dead = False
        self.rig.at = [X, Y, H + self.rig.long + 0.3]
        self.assertEqual(self.state()["tools"]["3"]["next"], "down")                        # it did not touch where it should have: near by hand
        self.assertTrue(self.go(3)["ok"])
        # the zero is moved while it measures: what was found then belongs to no zero
        self.rig.moves, self.rig.after = [], (4, lambda: self.be.run_mdi("G10 L2 P1 Z1"))
        before = self.app._table_z()
        done = self.go(3)
        self.rig.after = None
        self.assertIn("changed meanwhile", done["text"])
        self.assertEqual(self.app._table_z(), before)

    def test_what_is_refused_before_anything_moves(self):
        self.assertIn("Show its place", self.go(1)["text"])
        self.assertTrue(self.act("settings", kind="fixed", d=1.0)["ok"])
        self.assertIn("Show its place", self.go(1)["text"])
        self.zero()
        self.assertTrue(self.act("here")["ok"])
        at = self.rig.pos()
        go = lambda tool=1, what="tie", way="down", **q: self.go(tool, what, way=way, **q)["text"]  # noqa: E731
        self.assertIn("finger", go())
        self.pressed()
        self.finger = True
        self.assertIn("already", go())
        self.finger = False
        self.wired = False
        self.assertIn("motion.probe-input", go())
        self.wired = True
        self.assertIn("stands somewhere else", go(way="all"))
        self.assertIn("not in the spindle", go(2))
        self.assertIn("not tied", go(2, "length"))
        self.assertIn("Only a loose plate", go(1, "zero"))
        self.assertIn("not in the tool table", go(888, "length"))
        self.be.set_spindle(selector="CW")
        self.assertIn("spindle", go().lower())
        self.be.set_spindle(selector="OFF")
        self.assertTrue(self.app.setup_action({"action": "probe", "do": "settings", "tool": 99, "tip": 0.25})["ok"])
        self.assertIn("is the touch probe", go(99, "length"))
        for tool, what in ((True, "tie"), ("1", "tie"), (1, "x"), (0, "tie")):
            self.assertIn("Which tool", go(tool, what))
        for q in ({"kind": "x", "d": 1}, {"kind": "fixed", "d": 0}, {"kind": "plate", "d": 1}, {"kind": "fixed", "d": float("nan")}, {"kind": "fixed", "d": 1, "side": "up"}, {"kind": "fixed", "d": 1, "limit": 3}):
            self.assertFalse(self.act("settings", **q)["ok"])
        self.assertTrue(self.be.load_program_text(NGC.replace(" G43 H1", ""), name="NONE.ngc")[0])
        self.assertIn("no length", go())
        self.be.set_estop(True)
        self.assertIn("E-STOP", go())
        self.assertEqual((self.rig.moves, self.rig.pos()), ([], at))

    def test_a_program_in_another_work_offset(self):
        self.zero()
        self.place()
        self.assertTrue(self.be.load_program_text(NGC.replace("G54", "G55"), name="G55.ngc")[0])
        self.assertIn("G55", self.go(1, "tie", way="down")["text"])

    def test_it_is_kept_and_a_broken_file_is_no_setter(self):
        self.zero()
        self.place()
        self.measure(1, "tie")
        kept = json.loads(ts.SETTER_FILE.read_text())
        self.assertEqual((kept["kind"], kept["x"], kept["y"], kept["fresh"]), ("fixed", X, Y, True))
        again = ts.ToolSetter(self.app)
        self.assertEqual(again.settings(), self.app.setter.settings())
        self.app._lens = None                                                               # the service starts anew: the number is kept with the set
        self.assertTrue(self.state()["tied"])
        for bad in ("", "[]", '{"kind": "fixed"}', '{"kind": "plate", "d": 1}', '{"kind": "fixed", "d": 1, "x": 3, "last": [1]}'):
            ts.SETTER_FILE.write_text(bad)
            s = ts.ToolSetter(self.app).settings()
            self.assertTrue(s["kind"] == "" or s["x"] is None, bad)
        # another place: nothing of the old one holds
        self.assertTrue(self.act("here")["ok"])
        self.assertFalse(self.state()["tied"])

    def test_the_lengths_never_borrow_a_number_from_another_set(self):
        from tool_lengths import ToolLengths
        k = ToolLengths()
        k.zeroed(1, 0.5, (1, 2.0))
        k.tie_to(-3.0)
        self.assertEqual(ToolLengths(k.data()).tied((1, 2.0)), -3.0)
        self.assertIsNone(k.tied((2, 2.0)))
        self.assertIsNone(k.tied((1, 2.1)))
        k.zeroed(2, 0.7, (1, 2.0))                       # the same height, set with a tool of no set
        self.assertIsNone(k.tied((1, 2.0)))
        k.tie_to(1.0)
        self.assertTrue(k.unhomed())
        k.measured(2, 0.7, (1, 2.0))
        self.assertIsNone(k.tied((1, 2.0)))

    def test_the_mock_says_that_it_needs_a_machine(self):
        app = server.WebConsole(make_backend(demo=True))
        try:
            self.assertFalse(app.state_dict(app.backend.poll())["setter"]["can"])
            self.assertIn("needs a machine", app.setup_action({"action": "setter", "do": "start", "tool": 1})["message"])
        finally:
            app.stop()

    def test_every_stop_reaches_it(self):
        for act in (lambda: self.app.command("motion_stop"), lambda: self.app.command("reset"), lambda: self.app.command("estop"), lambda: self.act("stop")):
            self.app.setter.stopped.clear()
            act()
            self.assertTrue(self.app.setter.stopped.is_set())

    def test_metric(self):
        """a machine in millimetres: the same places and lengths"""
        with mock.patch.object(type(self.be), "ini_is_metric", True, create=True):
            self.assertEqual(self.app.setter.k(), 25.4)


if __name__ == "__main__":
    unittest.main()
