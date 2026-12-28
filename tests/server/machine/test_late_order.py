"""An order that begins motion and comes seconds late is not carried out (late_order.py): by itself, and sent to the service over a slow link."""
from __future__ import annotations

import http.client
import json
import sys
import threading
import time
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import late_order  # noqa: E402
import server  # noqa: E402
from lcnc_backend import make_backend  # noqa: E402


class WhatIsLate(unittest.TestCase):
    MOVES = (("/api/cmd", {"cmd": "cycle_start", "value": {}}), ("/api/cmd", {"cmd": "home"}), ("/api/cmd", {"cmd": "power"}), ("/api/cmd", {"cmd": "feed", "value": 60}), ("/api/cmd", {"cmd": "rapid", "value": 60}), ("/api/jog", {"action": "step", "axis": 0}),
             ("/api/jog", {"action": "cont_start"}), ("/api/jog", {"action": "go_home"}), ("/api/jog", {"action": "spindle", "dir": "CW"}), ("/api/mdi", {"action": "run", "cmd": "G0 X1"}), ("/api/setup", {"action": "zero_axis", "axis": "Z"}),
             ("/api/setup", {"action": "tool_zero", "tool": 3}), ("/api/setup", {"action": "probe", "do": "start"}), ("/api/setup", {"action": "inspect", "do": "there"}), ("/api/tools", {"action": "load", "tool": 3}), ("/api/check", {"do": "go"}), ("/api/classic", {"key": "SOFT 1"}))
    STOPS = (("/api/cmd", {"cmd": "estop"}), ("/api/cmd", {"cmd": "motion_stop"}), ("/api/cmd", {"cmd": "reset"}), ("/api/cmd", {"cmd": "feed", "value": 20}), ("/api/cmd", {"cmd": "rapid", "value": 20}), ("/api/jog", {"action": "cont_stop"}), ("/api/jog", {"action": "cont_hold", "axis": 0}),
             ("/api/jog", {"action": "spindle", "dir": "OFF"}), ("/api/setup", {"action": "probe", "do": "stop"}), ("/api/check", {"do": "let"}), ("/api/classic", {"key": "RESET"}), ("/api/edit", {"action": "save"}), ("/api/mdi", {"action": "preview"}))

    def test_what_begins_motion_is_late_and_what_stops_it_never_is(self):
        for path, req in self.MOVES:
            self.assertEqual(late_order.why("100.0", path, req, 103.0, feed=lambda: 50, rapid=lambda: 50), "", (path, req))
            self.assertIn("came 5 s late", late_order.why("100.0", path, req, 105.0, feed=lambda: 50, rapid=lambda: 50), (path, req))
        for path, req in self.STOPS:
            self.assertEqual(late_order.why("100.0", path, req, 160.0, feed=lambda: 50, rapid=lambda: 50), "", (path, req))

    def test_who_sends_no_time_is_not_held_up(self):
        for seen in (None, "", "x", "nan"):
            self.assertEqual(late_order.why(seen, "/api/cmd", {"cmd": "cycle_start"}, 1e6), "")


class OverASlowLink(unittest.TestCase):
    def setUp(self):
        self.app = server.WebConsole(make_backend(demo=True))
        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(self.app))
        self.srv.daemon_threads = True
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.app.start()
        self.app.command("simulate", False)
        self.addCleanup(lambda: (self.app.stop(), self.srv.shutdown(), self.srv.server_close()))

    def heard(self) -> str:
        """the service's time out of the stream, as a page hears it, in a state and in a ping"""
        c = http.client.HTTPConnection("127.0.0.1", self.srv.server_address[1], timeout=8)
        c.request("GET", "/api/events?changes=1")
        r, last, pinged = c.getresponse(), "", False
        while not pinged:
            line = r.readline()
            if line.startswith(b"event: ping"):
                pinged, last = True, r.readline().split(b": ")[1].strip().decode()
        c.close()
        self.assertLess(abs(time.monotonic() - float(last)), 1.0)
        return last

    def send(self, body, seen, hangs=0.0):
        """hangs: so long the request is on its way: its last bytes come only then"""
        data, c = json.dumps(body).encode(), http.client.HTTPConnection("127.0.0.1", self.srv.server_address[1], timeout=20)
        c.putrequest("POST", "/api/jog")
        for k, v in (("Content-Type", "application/json"), ("Content-Length", str(len(data))), ("X-Seen", seen)):
            c.putheader(k, v)
        c.endheaders()
        c.send(data[:5])
        time.sleep(hangs)
        c.send(data[5:])
        out = json.loads(c.getresponse().read())
        c.close()
        return out

    def test_a_jog_that_hangs_for_seconds_does_not_move_the_axis(self):
        jog, at = {"action": "step", "axis": "X", "dir": 1, "inc": 0.1, "rate": 0.5}, lambda: self.app.backend.poll().pos_mach[0]
        x = at()
        r = self.send(jog, self.heard(), hangs=4.5)
        self.assertFalse(r["ok"])
        self.assertRegex(r["message"], r"^Not done: this came [45] s late, as the connection is slow\. Look at the machine, then press again$")
        time.sleep(0.4)
        self.assertEqual(at(), x)
        self.assertTrue(self.send(jog, self.heard())["ok"])                     # pressed again, in time
        self.assertTrue(self.send({"action": "cont_stop"}, self.heard(), hangs=4.5)["ok"])          # a stop is never late


if __name__ == "__main__":
    unittest.main()
