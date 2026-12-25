"""Long programs in the service: moves written in few letters, tool changes far apart, what is sent to the page (python3 -m unittest)."""
import json
import math
import re
import tempfile
import threading
import time
import unittest
import urllib.request
from http.server import ThreadingHTTPServer

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import server
from tool_lengths import rest_of, stops

HEAD = "(made)\nG17 G40 G49 G80 G90 G91.1 G94\nG20\nG54\n"


def program(tools: int, moves: int, *, brief: bool) -> str:
    """So many tools with so many moves each over a face, written in full or in few letters."""
    out = [HEAD]
    for t in range(1, tools + 1):
        out += [f"T{t} M6 G43 H{t}\n", f"S{1000 + t} M3\n", "G0 X0 Y0\n", "G0 Z0.1\n", f"(CUT {t}: 1)\n", f"G1 Z-0.1 F{10 + t}\n"]
        was = (0.0, 0.0, -0.1)
        for i in range(1, moves):
            x, y, z = round(i * 0.01, 3), round(0.02 * (i % 3), 3), round(-0.1 - 0.001 * (i % 7), 4)
            if brief:
                short = lambda v: re.sub(r"^(-?)0\.", r"\1.", f"{v:g}")  # noqa: E731
                line = "".join(k + short(v) for k, v, w in zip("XYZ", (x, y, z), was) if v != w)
            else:
                line = f"G1 X{x:g} Y{y:g} Z{z:g}"
            out.append(line + "\n")
            was = (x, y, z)
        out.append("G0 Z1\n")
    return "".join(out) + "M30\n"


class LongProgram(unittest.TestCase):
    def test_moves_in_few_letters_are_the_same_moves(self):
        full, brief = (program(3, 400, brief=b) for b in (False, True))
        self.assertLess(len(brief), 0.8 * len(full))
        got = []
        for text in (full, brief):
            r = server._segments_result(server.parse_gcode_segments(text), gcode=text, changes=server.tool_changes(text))
            got.append((r, server.line_feeds(text), server._spindle_by_line(text), server.tool_changes(text)))
        self.assertEqual(got[0], got[1])
        self.assertEqual(got[0][0]["segments"][-2]["feed_ipm"], 13)
        self.assertEqual({s["tool"] for s in got[0][0]["segments"]}, {1, 2, 3})
        # what is no plain move is read as ever: metres of it in another unit, from where it is, with an offset
        for more in ("G21\nX25.4\n", "G91\nX1\nX1\nG90\n", "G92 X5\nX6\n", "G55\nG10 L2 P2 X1\nX2Y2\n", "G0\nX3\nG1\nX4\n"):
            segs = [server.parse_gcode_segments(HEAD + "G1 X1 Y1 Z0 F5\n" + m + "G1 X9 Y9\n") for m in (more, re.sub(r"^X", " X", more, flags=re.M))]
            self.assertEqual(*[[(s.x0, s.y0, s.z0, s.x1, s.y1, s.z1, s.kind, s.line) for s in q] for q in segs], more)

    def test_a_short_arc_is_a_few_chords_that_know_their_centre(self):
        arc = [s for s in server.parse_gcode_segments("G20 G17 G90 G91.1\nG1 X1 Y0 F9\nG3 X%.6f Y%.6f Z0.1 I-1 J0\n" % (math.cos(0.2), math.sin(0.2))) if getattr(s, "arc_c", None)]
        self.assertIn(len(arc), range(4, 9))
        self.assertAlmostEqual(arc[-1].z1, 0.1)
        self.assertTrue(all(abs(math.hypot(s.x1, s.y1) - 1) < 1e-6 and abs(s.arc_r - 1) < 1e-6 for s in arc))

    def test_the_rest_from_a_tool_on_is_found_soon(self):
        text = program(30, 6000, brief=True)
        began = time.process_time()
        found = stops(text)
        why = [rest_of(text, s["line"], (1, 2, 1), 2.0, only_why=True)[1] for s in found]
        self.assertLess(time.process_time() - began, 8)             # (it took minutes, with the page waiting)
        self.assertEqual([s["tool"] for s in found], list(range(1, 31)))
        self.assertEqual(set(why), {""})
        rest, no = rest_of(text, found[4]["line"], (1, 2, 1), 2.0)
        self.assertEqual(no, "")
        lines, was = rest.splitlines(), text.splitlines()
        self.assertEqual(lines[found[4]["line"] - 1:], was[found[4]["line"] - 1:])
        self.assertIn("F14 S1004", "\n".join(lines[:found[4]["line"] - 1]))      # the last feed and speed of the tool before
        self.assertEqual(rest_of(text.replace("(CUT 3: 1)", "G92 X1"), found[4]["line"])[0], None)

    def test_what_is_sent_is_the_same_however_long(self):
        for n in (10, 12_345):
            obj = {"title": 'a "segments": 0 b', "result": {"segments": [{"index": i, "end": [i / 3, 0, -1]} for i in range(n)], "bounds": {"min": [0, 0, 0], "max": [1, 1, 1]}}, "gcode": '"segments": 0', "ok": True}
            self.assertEqual(json.loads(server._as_json(obj)), json.loads(json.dumps(obj)))
        self.assertEqual(server._as_json([1, 2]), b"[1, 2]")

    def test_moves_worked_out_before_are_used_only_for_their_own_program(self):
        with tempfile.TemporaryDirectory() as d:
            app = server.WebConsole(server.make_backend(demo=True, program_dir=d))
            try:
                now = app.program_dict()
                version, moves = app.program_moves()
                self.assertEqual((version, moves["segments"]), (now["version"], now["result"]["segments"]))
                self.assertEqual(app.program_dict((version, moves))["result"], now["result"])
                self.assertEqual(app.program_dict((version - 1, {"segments": [], "bounds": None}))["result"], now["result"])
                # a second page that asks meanwhile gets the same ones; with another program they are worked out anew
                self.assertIs(app.program_moves()[1], moves)
                self.assertTrue(app.catalog_action({"action": "add", "name": "WHEEL.ngc", "text": program(2, 50, brief=True)})["ok"])
                self.assertTrue(app.catalog_action({"action": "load", "name": "WHEEL.ngc"})["ok"])
                other = app.program_moves()
                self.assertNotEqual(other[0], version)
                self.assertEqual(other[1]["segments"], app.program_dict()["result"]["segments"])
                self.assertNotEqual(other[1]["segments"], moves["segments"])
            finally:
                app.stop()

    def test_looking_at_a_program_in_the_list_does_not_hold_the_console_up(self):
        with tempfile.TemporaryDirectory() as d:
            app = server.WebConsole(server.make_backend(demo=True, program_dir=d))
            web = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(app))
            threading.Thread(target=web.serve_forever, daemon=True).start()
            try:
                self.assertTrue(app.catalog_action({"action": "add", "name": "WHEEL.ngc", "text": program(2, 50, brief=True)})["ok"])
                busy, go = threading.Event(), threading.Event()

                def console():                 # a cut goes on: the console is at its work all the time
                    with app._lock:
                        busy.set()
                        go.wait(30)
                threading.Thread(target=console, daemon=True).start()
                self.assertTrue(busy.wait(10))
                with urllib.request.urlopen(f"http://127.0.0.1:{web.server_address[1]}/api/catalog/preview?name=WHEEL.ngc", timeout=20) as r:
                    got = json.loads(r.read())
                self.assertFalse(go.is_set())
                self.assertEqual((got["ok"], [t for _n, t in got["tool_changes"]]), (True, [1, 2]))
                self.assertGreater(len(got["result"]["segments"]), 90)
            finally:
                go.set()
                web.shutdown()
                web.server_close()
                app.stop()


if __name__ == "__main__":
    unittest.main()
