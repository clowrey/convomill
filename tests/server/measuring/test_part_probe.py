"""Measuring a clamped piece with the touch probe (part_probe.py): the touches and the sums on a pretend machine with a pretend piece whose true sizes the
code is never told, and the console's side on the mock machine. On LinuxCNC's own motion: tests/linuxcnc/run-probe-check.sh sizes piece tip_width."""
import json
import math
import random
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import part_probe as pp
import pretend_block
import run_log
import test_touch_probe as tt
import touch_moves as tm
import touch_probe as tp
from pretend_probe import on_faces

# a block with a round boss on it and a bore; the program's zero is at OFF on the machine, and the probe's tip hangs lower than any number here says
OFF, TOP, D = (2.0, -1.0), -3.25, 0.25
HOLE, BOSS = (2.2, 1.0, 0.7512), (0.9, 1.1, 0.9034)              # x, y, how wide
WIDE, LONG, STEP = 3.0021, 1.9968, 0.4017                        # the block, and how high the boss stands


def touch(x, y, z, axis, sign, to, gap=0.1, allow=0.06):
    return {"x": x, "y": y, "z": z, "axis": axis, "sign": sign, "to": to, "gap": gap, "allow": allow}


def around(x, y, d, z, out):
    """four touches: in a hole from its middle, round a boss from outside"""
    if not out:
        return [touch(x, y, z, a, s, (x if a == "X" else y) + s * d / 2) for a in "XY" for s in (1, -1)]
    far = d / 2 + D / 2 + 0.15
    return [touch(x - s * far, y, z, "X", s, x - s * d / 2) for s in (1, -1)] + [touch(x, y - s * far, z, "Y", s, y - s * d / 2) for s in (1, -1)]


HEAD = {"first": {"x": 0.9, "y": 1.1, "z": 0.0, "near": 0.3}, "high": 0.2}
ITEMS = [{"id": "hole", "kind": "round", "name": "hole", "touches": around(2.2, 1.0, 0.75, -0.9, False)}, {"id": "boss", "kind": "round", "name": "boss", "touches": around(0.9, 1.1, 0.9, -0.33, True)},
         {"id": "x", "kind": "width", "name": "outside", "touches": [touch(-0.3, 1.0, -0.8, "X", 1, 0.0), touch(3.3, 1.0, -0.8, "X", -1, 3.0)]}, {"id": "y", "kind": "width", "name": "outside", "touches": [touch(1.5, -0.3, -0.8, "Y", 1, 0.0), touch(1.5, 2.3, -0.8, "Y", -1, 2.0)]},
         {"id": "deep", "kind": "depth", "name": "floor", "touches": [touch(1.6, 0.3, -0.3, "Z", -1, -0.4)]}]
SIZES = {"hole": HOLE[2], "boss": BOSS[2], "x": WIDE, "y": LONG, "deep": STEP}


def rig(beside=(0.0, 0.0), at=(0.95, 1.05, 0.3), **more):
    """the machine with the piece, that lies so far beside its place"""
    x, y = OFF[0] + beside[0], OFF[1] + beside[1]
    return tt.Pretend((at[0] + OFF[0], at[1] + OFF[1], at[2] + TOP), D, ((x, y, TOP - 1.4), (x + WIDE, y + LONG, TOP - STEP)), (x + HOLE[0], y + HOLE[1], HOLE[2]), (x + BOSS[0], y + BOSS[1], BOSS[2], TOP), **more)


def order(**more):
    q, why = pp.checked({**HEAD, "items": ITEMS, **more})
    assert q, why
    return q


class SizesTests(unittest.TestCase):
    def test_every_size_comes_out_right_also_beside_its_place(self):
        for beside in ((0, 0), (0.02, -0.015), (-0.03, 0.03)):
            r = rig(beside)
            rows = {q["id"]: q for q in pp.Inspect(r, D, OFF).all(order())}
            for name, want in SIZES.items():
                self.assertAlmostEqual(rows[name]["got"], want, delta=0.0012, msg=(name, beside))
            self.assertAlmostEqual(rows["hole"]["at"][0], HOLE[0] + beside[0], delta=0.001)
            self.assertAlmostEqual(rows["boss"]["at"][1], BOSS[1] + beside[1], delta=0.001)
            self.assertAlmostEqual(r.at[2], TOP + 0.2, delta=0.001)                    # it ends above everything

    def test_every_move_but_the_short_step_back_ends_at_a_touch(self):
        r = rig()
        pp.Inspect(r, D, OFF).all(order())
        self.assertTrue(all(guard or (way <= tm.BACK + 0.002 and feed <= tm.FAST) for _t, feed, guard, way in r.moves))
        self.assertTrue(all(f <= tm.GO for _t, f, _g, _w in r.moves))
        # across only above everything, as long as it is a way from place to place
        z = TOP + 0.3
        for t, _f, _g, way in r.moves:
            if way > 0.6 and "Z" not in t:
                self.assertGreater(z, TOP + 0.15)
            z = t.get("Z", z)

    def test_the_wire_off_ends_all_of_it(self):
        r = rig()
        c, n = pp.Inspect(r, D, OFF, done=lambda row: setattr(r, "dead", row["id"] == "hole")), []
        with self.assertRaisesRegex(tm.Halt, "Boss: nothing was touched .* wire on"):
            c.all(order())
        r = rig(dead=True)
        with self.assertRaisesRegex(tm.Halt, "Nothing within 0.5 in below"):
            pp.Inspect(r, D, OFF, done=n.append).all(order())
        self.assertEqual(n, [])
        self.assertGreater(r.at[2], TOP - 0.3)

    def test_something_in_the_way_ends_it(self):
        items = [{"id": "a", "kind": "depth", "name": "floor", "touches": [touch(0.9, 1.1, -0.3, "Z", -1, -0.4)]}]           # the boss stands there
        with self.assertRaisesRegex(tm.Halt, "came down on something"):
            pp.Inspect(rig(), D, OFF).all(order(items=items))
        with self.assertRaisesRegex(tm.Halt, "does not stand over the place"):
            pp.Inspect(rig(at=(1.5, 1.1, 0.3)), D, OFF).all(order())
        r = rig()
        r.limits = lambda: {"X": (-10, 10), "Y": (-10, 10), "Z": (-10, TOP + 0.15)}
        with self.assertRaisesRegex(tm.Halt, "no room above the piece"):
            pp.Inspect(r, D, OFF).all(order())

    def test_what_is_no_order_is_refused(self):
        good = ITEMS[2]["touches"]
        for bad in ({"first": None}, {"items": []}, {"items": [ITEMS[0]] * 61}, {"high": -1}, {"items": [{**ITEMS[2], "id": "../x"}]}, {"items": [{**ITEMS[2], "touches": good[:1]}]}, {"items": [{**ITEMS[2], "touches": [good[0], good[0]]}]},
                    {"items": [{**ITEMS[2], "touches": [{**good[0], "sign": -1}, good[1]]}]}, {"items": [{**ITEMS[2], "touches": [{**good[0], "allow": 2}, good[1]]}]}, {"items": [{**ITEMS[2], "touches": [{**good[0], "x": math.nan}, good[1]]}]},
                    {"items": [{**ITEMS[2], "touches": [{**good[0], "z": 5}, good[1]]}]}, {"items": [{**ITEMS[2], "kind": "depth"}]}, {"items": [{**ITEMS[0], "touches": ITEMS[0]["touches"][::-1]}]}):
            q, why = pp.checked({**HEAD, "items": ITEMS, **bad})
            self.assertIsNone(q, bad)
            self.assertTrue(why)

    def test_the_simulators_piece_is_found_a_little_off(self):
        rnd = random.Random(4)
        for _ in range(3):
            q = order()
            faces = pretend_block.faces(q, D, OFF, TOP, rnd.uniform)
            r = rig()
            r.touching = lambda at=None, r=r, faces=faces: on_faces(*r.at, D / 2, faces)
            rows = {x["id"]: x["got"] for x in pp.Inspect(r, D, OFF).all(q)[1:]}
            for name, want in {"hole": 0.75, "boss": 0.9, "x": 3.0, "y": 2.0, "deep": 0.4}.items():
                self.assertAlmostEqual(rows[name], want, delta=0.006)


class ConsoleTests(unittest.TestCase):
    """The console takes the mock for a real machine; a pretend rig moves."""
    act, ready, tick = tt.ConsoleTests.act, tt.ConsoleTests.ready, tt.ConsoleTests.tick
    state = tt.ConsoleTests.state

    def setUp(self):
        tt.ConsoleTests.setUp(self)
        self.app.inspect.rig_of = self.app.probe.rig_of
        poll, test = self.be.poll, self
        self.be.poll = lambda: tt.dataclasses.replace(poll(), pos_mach=tuple(test.rig.at))
        self.rig = rig()
        self.assertTrue(self.app.setup_action({"action": "set_offset", "index": 1, "mode": "origin", "x": OFF[0], "y": OFF[1], "z": 1})["ok"])
        end = time.monotonic() + 3
        while abs(self.be.poll().g5x_offset[1] - OFF[1]) > 1e-6 and time.monotonic() < end:
            time.sleep(0.01)

    def do(self, do, **q):
        return self.app.setup_action({"action": "inspect", "do": do, "version": self.be.program_version(), **q})

    def now(self):
        return self.app.state_dict(self.be.poll())["inspect"]

    def ended(self):
        end = time.monotonic() + 40
        while (self.app.inspect.busy or not self.app.inspect.done) and time.monotonic() < end:
            time.sleep(0.01)
        return self.now()["done"]

    def test_the_whole_way(self):
        self.assertIn("not in the spindle", self.do("start", **HEAD, items=ITEMS)["message"])
        self.act("settings", tool=99, tip=D)
        self.act("in")
        self.assertIn("finger", self.do("start", **HEAD, items=ITEMS)["message"])
        self.ready()
        self.assertFalse(self.do("stem", stem=0.01)["ok"])
        self.assertTrue(self.do("stem", stem=1.2)["ok"])
        self.assertEqual(json.loads(tp.PROBE_FILE.read_text()), {"tool": 99, "tip": D, "stem": 1.2})
        before = self.be.poll().g5x_offset
        self.rig.at = [0, 0, 0]
        self.assertIn("over the place", self.do("start", **HEAD, items=ITEMS)["message"])
        self.assertTrue(self.do("there", **HEAD, items=ITEMS)["ok"])
        self.assertTrue(self.ended()["ok"])
        self.assertEqual([round(v, 3) for v in self.rig.at], [2.9, 0.1, 9.99])
        self.rig.at[2] = TOP + 0.4
        self.assertTrue(self.do("start", **HEAD, items=ITEMS)["ok"])
        self.assertIn("measuring", self.do("start", **HEAD, items=ITEMS)["message"])
        self.assertIn("measuring", self.act("start", kind="top")["message"])
        self.assertFalse(self.act("settings", tool=99, tip=0.5)["ok"])
        done = self.ended()
        self.assertTrue(done["ok"], done)
        rows = {r["id"]: r for r in self.now()["rows"]}
        for name, want in SIZES.items():
            self.assertAlmostEqual(rows[name]["got"], want, delta=0.0012)
        self.assertEqual(self.be.poll().g5x_offset, before)                                    # nothing was set
        self.assertIn("nothing to take", self.do("take", axes={"X": 0.01})["message"].lower())
        self.assertIn("no list of runs", self.do("note", rows=[{"what": "Bore", "off": 0.001, "good": True}])["message"])

    def test_a_stop_and_a_changed_zero(self):
        self.ready()
        self.assertTrue(self.do("start", **HEAD, items=ITEMS)["ok"])
        move, app = self.rig.move, self.app
        self.rig.move = lambda *a, **k: (_ for _ in ()).throw(tm.Halt("Stopped")) if app.inspect.stopped.is_set() else move(*a, **k)
        app.command("motion_stop")
        done = self.ended()
        self.assertFalse(done["ok"])
        self.assertIn("Stopped", done["text"])
        self.app.inspect.done = None
        self.rig = rig()
        self.app.setup_action({"action": "select_wcs", "index": 2})
        self.assertIn("G54", self.do("start", **HEAD, items=ITEMS)["message"])

    def test_a_piece_that_lies_elsewhere(self):
        """one side in X, one in Y: the zero moves by what was measured, and only after a yes"""
        self.ready()
        sides = [{"id": "x", "kind": "side", "name": "the left", "touches": [touch(-0.475, 1.0, -0.8, "X", 1, 0.0, 0.3, 0.3)]}, {"id": "y", "kind": "side", "name": "the back", "touches": [touch(1.5, 2.475, -0.8, "Y", -1, LONG, 0.3, 0.3)]}]
        for beside in ((0.004, 0.0), (-0.2, 0.1)):
            self.app.inspect.done = None
            self.rig = rig(beside)
            before = self.be.poll().g5x_offset
            self.assertTrue(self.do("start", what="piece", **HEAD, items=sides)["ok"])
            self.assertTrue(self.ended()["ok"])
            rows = {r["id"]: r for r in self.now()["rows"]}
            self.assertNotIn("top", rows)                                                      # the probe's length is not known against this zero
            self.assertAlmostEqual(rows["x"]["got"], beside[0], delta=0.001)
            self.assertAlmostEqual(rows["y"]["got"] - LONG, beside[1], delta=0.001)
            self.assertEqual(self.be.poll().g5x_offset, before)
            self.assertFalse(self.do("take", axes={"Z": 0.1})["ok"])
            self.assertFalse(self.do("take", axes={"X": 5})["ok"])
            self.assertFalse(self.do("take", axes={})["ok"])
            self.assertTrue(self.do("take", axes={"X": beside[0], "Y": beside[1]})["ok"])
            now = self.be.poll().g5x_offset
            self.assertAlmostEqual(now[0] - before[0], beside[0], delta=1e-5)
            self.assertAlmostEqual(now[1] - before[1], beside[1], delta=1e-5)
            self.assertFalse(self.do("take", axes={"X": 0.1})["ok"])                           # once
            self.app.setup_action({"action": "set_offset", "index": 1, "mode": "origin", "x": OFF[0], "y": OFF[1], "z": 1})
            time.sleep(0.05)

    def test_after_a_turn_the_piece_is_found_in_the_work_offset_of_its_holding(self):
        self.assertTrue(self.be.load_program_text(tt.NGC.replace("T2 M6 G43 H2", "G55\nT2 M6 G43 H2"), name="TURN.ngc")[0])
        self.ready()
        self.app.setup_action({"action": "select_wcs", "index": 2})
        self.assertTrue(self.app.setup_action({"action": "set_offset", "index": 2, "mode": "origin", "x": OFF[0], "y": OFF[1], "z": 1})["ok"])
        time.sleep(0.1)
        side = [{"id": "x", "kind": "side", "name": "the left", "touches": [touch(-0.475, 1.0, -0.8, "X", 1, 0.0, 0.3, 0.3)]}]
        self.assertIn("G54", self.do("start", what="piece", **HEAD, items=side)["message"])
        stop = next(s for s in self.app._program_stops(self.be.program_info()) if s["tool"] == 2)
        self.app._from = {"tool": 2, "line": stop["line"], "version": self.be.program_version()}
        self.rig = rig((0.01, 0))
        r = self.do("start", what="piece", **HEAD, items=side)
        self.assertTrue(r["ok"], r["message"])
        self.assertTrue(self.ended()["ok"])
        self.assertTrue(self.do("take", axes={"X": 0.01})["ok"])
        self.assertAlmostEqual(self.be.poll().g5x_offset[0], OFF[0] + 0.01, delta=1e-5)

    def test_z_of_a_piece_when_the_probes_length_is_known(self):
        self.ready()
        self.rig = tt.Pretend((1, 1, 0.3))
        self.assertTrue(self.act("start", kind="top", block=tt.BLOCK)["ok"])                   # its zero was set with the probe
        tt.ConsoleTests.ended(self)
        self.assertTrue(self.now()["z"])
        z = self.be.poll().g5x_offset[2]
        self.rig = rig()
        side = [{"id": "x", "kind": "side", "name": "the left", "touches": [touch(-0.475, 1.0, -0.8, "X", 1, 0.0, 0.3, 0.3)]}]
        self.assertTrue(self.do("start", what="piece", **HEAD, items=side)["ok"])
        self.assertTrue(self.ended()["ok"])
        top = next(r for r in self.now()["rows"] if r["id"] == "top")["got"]
        self.assertAlmostEqual(top, TOP, delta=0.001)                                          # (the other block's top was at 0)
        self.app.inspect._found and self.assertTrue(self.do("take", axes={"Z": -0.5})["ok"])
        self.assertAlmostEqual(self.be.poll().g5x_offset[2], z - 0.5, delta=1e-5)
        self.assertTrue(self.now()["z"])                                                       # still the same set of lengths

    def test_the_tips_true_width(self):
        """said to be 0.25, and it is 0.247: the hole shows it, and so does a block"""
        self.ready()
        for how, size, at in (("hole", HOLE[2], (2.25, 1.02, -0.9)), ("block", WIDE, (1.5, 1.6, 0.0))):
            self.app.probe.keep(tip=D)
            self.app.inspect.done = None
            self.rig = rig(at=at)
            self.rig.r, self.rig.boss = 0.247 / 2, None
            self.assertTrue(self.do("tip", **{"in": how}, size=size)["ok"])
            done = self.ended()
            self.assertTrue(done["ok"], done)
            self.assertAlmostEqual(self.app.probe.settings()["tip"], 0.247, delta=0.001)
        self.app.inspect.done = None
        self.app.probe.keep(tip=D)
        self.rig = rig(at=(2.25, 1.02, -0.9))
        self.assertTrue(self.do("tip", **{"in": "hole"}, size=0.7)["ok"])                      # the wrong ring
        self.assertFalse(self.ended()["ok"])
        self.assertEqual(self.app.probe.settings()["tip"], D)
        self.assertTrue(self.app._tool_lengths(self.be.poll()) is not None)

    def test_one_line_in_the_run_log(self):
        with tempfile.TemporaryDirectory() as t:
            log = run_log.RunLog(Path(t) / "runs.jsonl")
            row = lambda i, name: {"id": i, "program": name, "tools": [], "start": i, "end": i, "ended": "finished"}  # noqa: E731
            log._change(lambda rows: [*rows, row(1, "TWO.ngc"), row(2, "TWO.ngc"), row(3, "OTHER.ngc")])
            with mock.patch.object(self.app, "runs", log):
                r = self.do("note", rows=[{"what": "Bore 0.5 in", "off": -0.0031, "good": False}, {"what": "Slot <b>", "off": 0.0002, "good": True}])
                self.assertTrue(r["ok"], r)
                self.assertTrue(self.do("note", rows=[{"what": "Bore 0.5 in", "off": -0.0031, "good": False}, {"what": "Slot", "off": 0.0002, "good": True}])["ok"])
            self.assertEqual([q.get("measured") for q in log.newest()], [None, "Measured 2, 1 good: Bore 0.5 in 0.0031 in too small", None])


if __name__ == "__main__":
    unittest.main()
