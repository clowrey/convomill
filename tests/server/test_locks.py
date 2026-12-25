"""How long the console's lock is held in the usual work of a page (measure_service.py), and that what is worked out before it is taken is used only for its own
program (python3 -m unittest)."""
import gc
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import long_work
import measure_service
import server
import lcnc_backend  # noqa: E402  (server.py puts its folder on the path)


class Locks(unittest.TestCase):
    def test_no_piece_of_the_usual_work_holds_the_state_up(self):
        kept = server.TOOLS_OUT_FILE
        self.addCleanup(setattr, server, "TOOLS_OUT_FILE", kept)
        with tempfile.TemporaryDirectory() as tmp:
            w = measure_service.Watched(Path(tmp))
            try:
                # against the time one reading of the same program takes here and now: a computer with much to do is slow in both
                text = measure_service.long_program(1_000_000)
                alone = min(self.timed(lambda: lcnc_backend.parse_gcode_segments(text)) for _ in range(2))
                worst = {}
                for name, act in measure_service.usual(w, 1_000_000):
                    r = w.during(act)
                    worst[f"{name} ({r['by']})"] = r["held"]
                most = max(worst, key=worst.get)
                self.assertLess(worst[most], max(0.25, 0.9 * alone), f"the lock was held for {worst[most]:.2f} s: {most}")
            finally:
                w.close()

    @staticmethod
    def timed(act):
        import time
        t = time.perf_counter()
        act()
        return time.perf_counter() - t


class ReadAhead(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.b = server.make_backend(demo=True, program_dir=self.tmp.name)

    def test_what_was_read_before_is_what_is_loaded(self):
        text = "G20 G90\nG0 X0 Y0 Z1\n\nG1 X1 F5\no<dp_x> call [1]\nM30\n"
        ways = []
        for ahead in (False, True):
            if ahead:
                self.b.read_ahead(text)
                with mock.patch.object(lcnc_backend, "parse_gcode_segments", side_effect=AssertionError("read twice")):
                    self.assertTrue(self.b.load_program_text(text, name="A.ngc")[0])
            else:
                self.assertTrue(self.b.load_program_text(text, name="A.ngc")[0])
            info = self.b.program_info()
            ways.append(([(s.x1, s.y1, s.z1, s.kind, s.line) for s in info["segments"]], list(info["lines"]), info["gcode"], self.b._ngc_sub_call_lines, self.b._ngc_line_count, self.b.program_units_hint()))
        self.assertEqual(ways[0], ways[1])
        self.assertEqual(ways[0][3], [5])

    def test_another_program_or_other_tools_are_read_anew(self):
        a, b = "G20 G90\nG0 X0 Y0 Z1\nG1 X1 F5\nM30\n", "G20 G90\nG0 X0 Y0 Z1\nG1 X2 F5\nM30\n"
        self.b.read_ahead(a)
        self.b.load_program_text(b, name="B.ngc")
        self.assertEqual(self.b.program_info()["segments"][-1].x1, 2)
        self.b.read_ahead(a)
        with mock.patch.object(self.b, "_tool_diameter_map", return_value={1: 0.123}), mock.patch.object(lcnc_backend, "parse_gcode_segments", wraps=lcnc_backend.parse_gcode_segments) as read:
            self.b.load_program_text(a, name="A.ngc")
        self.assertEqual(read.call_count, 1)
        self.assertIsNone(self.b._ahead)                # and it is not kept: a long one is big

    def test_garbage_is_searched_for_again_afterwards(self):
        with long_work.many_objects():
            with long_work.many_objects():
                self.assertFalse(gc.isenabled())
            self.assertFalse(gc.isenabled())
        self.assertTrue(gc.isenabled())

    def test_a_long_list_goes_some_at_a_time_and_only_when_nobody_has_it(self):
        dropped = []

        class Watched(long_work.Many):
            def __delitem__(self, k):
                dropped.append(k)
                super().__delitem__(k)
        moves = {"segments": Watched(range(50_000))}
        mine = moves["segments"]
        del moves
        self.assertEqual((len(mine), dropped), (50_000, []))
        del mine
        self.assertEqual(len(dropped), 3)

    def test_pages_that_ask_while_the_moves_of_the_last_one_go_get_all_of_them(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = server.WebConsole(server.make_backend(demo=True, program_dir=tmp))
            self.addCleanup(app.stop)
            app.catalog_action({"action": "add", "name": "L.ngc", "text": measure_service.long_program(600_000)})
            self.assertTrue(app.catalog_action({"action": "load", "name": "L.ngc"})["ok"])
            many, wrong = len(app.backend.program_info()["segments"]), []

            def page():
                for _ in range(4):
                    got = app.program_dict(app.program_moves())
                    if len(got["result"]["segments"]) != many:
                        wrong.append(len(got["result"]["segments"]))
                    del got
            pages = [threading.Thread(target=page) for _ in range(3)]
            for p in pages:
                p.start()
            for p in pages:
                p.join()
            self.assertEqual(wrong, [])

    def test_an_answer_in_pieces_is_the_same_answer(self):
        import json
        import zlib
        for n in (0, 4999, 5000, 7001):
            obj = {"a": 'x "segments": 0', "result": {"segments": [{"index": i} for i in range(n)], "bounds": None}, "z": [1]}
            sent = b"".join(long_work.chunks(long_work.packed(long_work.json_parts(obj))))
            body = b""
            while True:
                size, _, rest = sent.partition(b"\r\n")
                if not int(size, 16):
                    break
                body, sent = body + rest[:int(size, 16)], rest[int(size, 16) + 2:]
            self.assertEqual(json.loads(zlib.decompress(body, 31)), obj)


class Lines(unittest.TestCase):
    def test_a_line_of_the_program_is_worked_out_anew_when_anything_in_it_changes(self):
        import copy
        from console_core import ProgBlock
        b = ProgBlock("1", {"X": "1", "Y": "2"}, extra_words=[["Z", "3"]])

        def same():
            self.assertEqual(b.format(4), copy.deepcopy(b)._format(4) if b.raw_override is None else b.raw_override)
            return b.format(4)
        seen = [same()]
        self.assertIs(b.format(4), b.format(4))

        def change(act):
            act()
            seen.append(same())
        change(lambda: b.fields.update(X="1.5"))
        change(lambda: b.extra_words[0].__setitem__(1, "7"))
        change(lambda: setattr(b, "deleted", True))
        change(lambda: setattr(b, "event_slash", True))
        change(lambda: setattr(b, "seq", "9.5"))
        change(lambda: b.fields.update(Q="1", V="2"))
        change(lambda: setattr(b, "event_id", "T"))
        change(lambda: setattr(b, "raw_override", "(X)"))
        self.assertEqual(len(set(seen)), len(seen), seen)
        self.assertNotEqual(ProgBlock("1", {}).format(1), ProgBlock("1", {}).format(2))
        self.assertEqual(b, copy.copy(b))


class Changes(unittest.TestCase):
    def test_the_changes_put_together_are_the_state(self):
        import json
        with tempfile.TemporaryDirectory() as tmp:
            app = server.WebConsole(server.make_backend(demo=True, program_dir=tmp))
            self.addCleanup(app.stop)

            def look():
                app._next_push = 0
                app.tick_once()
            look()
            had, now, seq = dict(app._state_parts), json.loads(app._state_json), app._state_seq
            for act in (lambda: app.command("simulate", True), lambda: app.command("cycle_start"), lambda: None, lambda: app.command("estop")):
                act()
                look()
                new, js, had = app.wait_change(seq, 0.01, had)
                self.assertGreater(new, seq)
                seq, change = new, json.loads(js)
                self.assertLess(len(change), len(now))
                now |= change
                self.assertEqual(now, json.loads(app._state_json))
            self.assertTrue(now["estop"])
            new, js, had = app.wait_change(seq, 0.01, had)          # quiet
            self.assertEqual((new, js), (seq, "{}"))


if __name__ == "__main__":
    unittest.main()
