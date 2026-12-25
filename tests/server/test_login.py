"""The login (login.py, hardware.py) over real connections: which route takes what, who gets in, what always works, and what a password file may be."""
from __future__ import annotations

import ast
import contextlib
import http.client
import inspect
import io
import json
import os
import re
import socket
import stat
import subprocess
import sys
import tempfile
import textwrap
import threading
import time
import unittest
from pathlib import Path
from unittest import mock


sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
ROOT = folders.REPO

import connections  # noqa: E402
import hardware  # noqa: E402
import login  # noqa: E402
import server  # noqa: E402
from lcnc_backend import make_backend  # noqa: E402

# made up for these tests, and used nowhere else
WORD, LOOKWORD, NEWWORD = "seven brass elbows", "only a window seat", "eleven tin whistles"
LIGHT = {"n": 1 << 14, "r": 8, "p": 1}      # the least a file may have: the tests ask often


class Clock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


class Shop:
    """A service on the mock machine with a login of its own. real: something can move."""

    def __init__(self, case: unittest.TestCase, *, real: bool = True, word: str = "", look: str = "", looking: str = "free"):
        self.tmp = tempfile.TemporaryDirectory()
        case.addCleanup(self.tmp.cleanup)
        case.enterContext(mock.patch.dict(login.COST, LIGHT))
        self.app = server.WebConsole(make_backend(demo=True))
        case.addCleanup(self.app.stop)
        self.app._ensure_ai = lambda: None
        self.clock = Clock()
        self.path = Path(self.tmp.name) / "shop" / "login.json"
        self.who = login.Login(self.app.backend, self.path, clock=self.clock)
        self.who.hardware.there = lambda: real
        self.said = io.StringIO()
        case.enterContext(contextlib.redirect_stderr(self.said))
        if word:
            self.who.change(run=login._record(word), look=login._record(look) if look else None, looking=looking)
        self.srv = connections.Server(("127.0.0.1", 0), server.make_handler(self.app, self.who))
        self.port = self.srv.server_port
        threading.Thread(target=self.srv.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True).start()
        case.addCleanup(self.srv.server_close)
        case.addCleanup(self.srv.shutdown)

    def ask(self, method, path, body=None, cookie="", raw=None, **headers):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=20)
        try:
            h = {**({"Content-Type": "application/json"} if method == "POST" else {}), **({"Cookie": cookie} if cookie else {}), **{k.replace("_", "-"): v for k, v in headers.items()}}
            c.request(method, path, raw if raw is not None else json.dumps(body if body is not None else {}) if method == "POST" else None, h)
            r = c.getresponse()
            if path.startswith("/api/events") and r.status == 200:
                return r.status, r.headers, r.fp.readline()
            text = r.read()
            return r.status, r.headers, json.loads(text) if r.headers.get("Content-Type") == "application/json" and text else text
        finally:
            c.close()

    def enter(self, word=WORD, **headers):
        code, h, got = self.ask("POST", "/api/login", {"action": "login", "password": word}, **headers)
        return code, (h.get("Set-Cookie") or "").split(";")[0], got

    def begun(self, path, body: bytes, cookie="", held=0) -> socket.socket:
        """a request whose last bytes are held back"""
        s = socket.create_connection(("127.0.0.1", self.port), timeout=20)
        s.sendall(f"POST {path} HTTP/1.1\r\nHost: 127.0.0.1:{self.port}\r\nContent-Type: application/json\r\nCookie: {cookie}\r\nContent-Length: {len(body)}\r\n\r\n".encode() + body[:len(body) - held])
        return s

    def may(self, cookie="") -> str:
        return self.ask("GET", "/api/login", cookie=cookie)[2]["may"]


def routes(method: str) -> list[str]:
    """every path that server.py's do_GET or do_POST names, read from its source"""
    src = textwrap.dedent(inspect.getsource(server.make_handler))
    fn = next(n for n in ast.walk(ast.parse(src)) if isinstance(n, ast.FunctionDef) and n.name == f"do_{method}")
    found = {n.value for n in ast.walk(fn) if isinstance(n, ast.Constant) and isinstance(n.value, str) and re.fullmatch(r"/[\w./]*", n.value)}
    return sorted((found | {f"/api/part/{k}" for k in server.DRAWINGS}) - {"/api/part/"} if method == "GET" else {p for p in found if p.startswith("/api/")})


class Routes(unittest.TestCase):
    def test_every_route_takes_what_the_lists_say_and_the_rest_takes_the_password(self):
        gets, posts = routes("GET"), routes("POST")
        self.assertGreater(len(gets), 20)
        self.assertGreater(len(posts), 12)
        self.assertEqual(set(gets) - login.LOOKS - login.KEPT - {"/current.html", "/index.html"}, set(), "a new GET route takes the password, which may break the page for who only looks. If they may see it, put it on login.LOOKS, else on login.KEPT")
        self.assertFalse(login.LOOKS & login.KEPT)
        for path in login.KEPT:
            self.assertEqual(login.need("GET", path), login.RUN, path)
        for path in posts:
            self.assertEqual(login.need("POST", path), login.RUN, path)
        # what lets somebody in is short: the login itself
        self.assertEqual(login.OPEN, {"/login.html", "/api/login", *("/" + folders.address_of(n) for n in ("login_page.js", "login.js", "page.css"))})

        shut = Shop(self, word=WORD, look=LOOKWORD, looking="password")
        run, look = shut.enter()[1], shut.enter(LOOKWORD)[1]
        for path in gets:
            nobody, looks, runs = (shut.ask("GET", path, cookie=c)[0] for c in ("", look, run))
            self.assertIn(nobody, (401, 302), path)
            if path in login.KEPT:
                self.assertEqual((looks, runs), (401, 200), path)
                continue
            self.assertIn(looks, (200, 404) if path.startswith("/api/part/") else (200,), path)
            self.assertEqual(looks, runs, path)
        for path in posts:
            for cookie in ("", look, "mill_login=nonsense"):
                code, _h, got = shut.ask("POST", path, {"action": "x", "cmd": "power", "key": "X"}, cookie=cookie)
                self.assertEqual((code, got["ok"], got["login"]), (401, False, True), path)
                self.assertEqual(set(got), {"ok", "login", "message"}, path)
            self.assertEqual(shut.ask("POST", path, {"action": "x", "cmd": "x", "key": "x"}, cookie=run)[0], 200, path)

    def test_a_route_that_somebody_adds_is_closed(self):
        shop = Shop(self, word=WORD)
        inner = shop.srv.RequestHandlerClass

        class More(inner):
            def do_GET(self):
                return self._json({"secret": 1}) if self.path.startswith(("/api/new", "/dump", "/api/program/all")) else super().do_GET()

            def do_POST(self):
                return self._json({"moved": 1}) if self.path == "/api/new" else super().do_POST()

            def do_PUT(self):
                return self._json({"moved": 1})
            do_DELETE = do_PUT
        shop.srv.RequestHandlerClass = More
        run = shop.enter()[1]
        for method, path, code in (("GET", "/api/new", 401), ("GET", "/dump", 404), ("GET", "/api/program/all", 401), ("POST", "/api/new", 401), ("PUT", "/api/program", 401), ("DELETE", "/", 401)):
            self.assertEqual(shop.ask(method, path)[0], code, (method, path))
            self.assertEqual(shop.ask(method, path, cookie=run)[0], 200, (method, path))

    def test_odd_ways_to_write_a_path_are_no_way_in(self):
        shop = Shop(self, word=WORD, looking="password")
        for path in ("//api/program", "/./api/program", "/api/../api/program", "/api/program/", "/API/PROGRAM", "/api/%70rogram", "/api/program;x", "/api/program?login.html", "/login.html/../api/program",
                     "/login.js/../next.js", "/..%2flogin.py", "/../login.py", "/static/../../server.py", "http://127.0.0.1/api/program", "/api/program%00", "/next.js"):
            code, _h, got = shop.ask("GET", path)
            self.assertIn(code, (401, 404), path)
            self.assertNotIn(b"segments", got if isinstance(got, bytes) else json.dumps(got).encode())
        self.assertEqual(shop.ask("GET", "/login.html")[0], 200)

    def test_with_free_looking_everything_can_be_seen_and_nothing_done(self):
        shop = Shop(self, word=WORD)
        for path in set(routes("GET")) - login.KEPT:
            self.assertIn(shop.ask("GET", path)[0], (200, 404) if path.startswith("/api/part/") else (200,), path)
        self.assertEqual(shop.ask("GET", "/" + folders.address_of("page.js"))[0], 200)
        self.assertEqual(shop.ask("GET", "/prebuilt/none.json")[0], 404)
        shop.app._ensure_ai = lambda: self.fail("the assistant is not started for who only looks")
        ai = shop.ask("GET", "/api/ai")[2]
        self.assertEqual((ai["available"], ai["turns"], ai["error"]), (False, [], "Log in to use the assistant"))
        for path, body in (("/api/cmd", {"cmd": "cycle_start"}), ("/api/cmd", {"cmd": "power"}), ("/api/cmd", {"cmd": "simulate", "value": True}), ("/api/cmd", {"cmd": "feed", "value": 150}),
                           ("/api/cmd", {"cmd": "sim_pause"}), ("/api/jog", {"action": "cont_start", "axis": "X", "dir": 1}), ("/api/jog", {"action": "cont_hold", "axis": "X"}), ("/api/jog", {"action": "spindle", "dir": "CW"}),
                           ("/api/mdi", {"action": "run", "cmd": "G0 X1"}), ("/api/tools", {"action": "delete", "tool": 1}), ("/api/ai", {"action": "send", "text": "make a plate"}), ("/api/classic", {"key": "SOFT 1"})):
            code, _h, got = shop.ask("POST", path, body)
            self.assertEqual((code, got["login"]), (401, True), body)
            self.assertIn("Log in", got["message"])


class Stops(unittest.TestCase):
    def test_everybody_can_stop_the_machine(self):
        for shop in (Shop(self, word=WORD, looking="password"), Shop(self)):
            be = shop.app.backend
            for body, path in (({"cmd": "estop"}, "/api/cmd"), ({"cmd": " EStop "}, "/api/cmd"), ({"cmd": "motion_stop"}, "/api/cmd"), ({"cmd": "reset"}, "/api/cmd"), ({"action": "cont_stop", "axis": "X"}, "/api/jog"),
                               ({"action": "cont_stop"}, "/api/jog"), ({"key": "RESET"}, "/api/classic")):
                code, _h, got = shop.ask("POST", path, body)
                self.assertEqual(code, 200, body)
                self.assertLessEqual(set(got) if shop.who.kept().looking == "password" else set(), {"ok", "message"}, body)        # no state for who may not look
            be.machine_on(True)
            shop.ask("POST", "/api/cmd", {"cmd": "estop"})
            self.assertTrue(be.poll().estop)

    def test_a_stop_carries_nothing_else_along(self):
        shop = Shop(self, word=WORD)
        with mock.patch.object(shop.app, "command", return_value={"ok": True}) as cmd, mock.patch.object(shop.app, "jog_action", return_value={"ok": True}) as jog:
            shop.ask("POST", "/api/cmd", {"cmd": "reset", "value": {"confirm": True}, "action": "x"})
            shop.ask("POST", "/api/cmd", raw='{"cmd": "cycle_start", "cmd": "estop"}')
            shop.ask("POST", "/api/jog", {"action": "cont_stop", "axis": {"x": 1}, "dir": 1, "confirm": True})
            for raw in ('{"cmd": "estop", "cmd": "cycle_start"}', '{"cmd": ["estop"]}', '{"cmd": "estop\\u0000"}', '["estop"]', '{"cmd": "estop"', "", '{"CMD": "estop"}'):
                self.assertEqual(shop.ask("POST", "/api/cmd", raw=raw)[0], 401, raw)
            self.assertEqual(shop.ask("POST", "/api/cmd", raw=json.dumps({"cmd": "estop", "value": "x" * 5000}))[0], 401)
            self.assertEqual([c.args for c in cmd.call_args_list], [("reset", None), ("estop", None)])
            self.assertEqual([c.args for c in jog.call_args_list], [({"action": "cont_stop"},)])

    def test_stop_does_not_wait_for_somebody_who_logs_in(self):
        shop = Shop(self, word=WORD)
        login.COST.update({"n": 1 << 15, "p": 8})
        shop.who.change(run=login._record(WORD))
        long = time.monotonic()
        shop.enter("not that one")
        long = time.monotonic() - long
        for _ in range(4):
            threading.Thread(target=shop.enter, args=("not that one",), daemon=True).start()
        time.sleep(long / 4)
        worst = 0.0
        for _ in range(8):
            t = time.monotonic()
            self.assertEqual(shop.ask("POST", "/api/cmd", {"cmd": "estop"})[0], 200)
            worst = max(worst, time.monotonic() - t)
        self.assertLess(worst, max(0.25, long / 2), f"a try takes {long:.2f} s")


class Held(unittest.TestCase):
    MOVE = json.dumps({"action": "run", "cmd": "G0 X1.5"}).encode()

    def test_what_was_begun_before_the_login_ended_is_not_carried_out(self):
        shop = Shop(self, word=WORD)
        ends = (lambda c: shop.ask("POST", "/api/login", {"action": "logout_all"}, cookie=c), lambda c: shop.ask("POST", "/api/login", {"action": "logout"}, cookie=c),
                lambda c: login.Login(None, shop.path).change(), lambda c: setattr(shop.clock, "t", shop.clock.t + 13 * 3600))
        with mock.patch.object(shop.app, "mdi_action", return_value={"ok": True}) as move, mock.patch.object(shop.app, "command", return_value={"ok": True}) as cmd:
            for end in ends:
                cookie = shop.enter()[1]
                for path, body in (("/api/mdi", self.MOVE), ("/api/cmd", b'{"cmd": "power"' + b" " * 5000 + b"}")):
                    with self.subTest(path=path), shop.begun(path, body, cookie, held=3) as s:
                        time.sleep(0.15)            # its head has been read by now, and was good
                        end(cookie)
                        s.sendall(body[-3:])
                        self.assertTrue(s.recv(400).startswith(b"HTTP/1.1 401 "))
                    cookie = shop.enter()[1]
            self.assertEqual((move.call_count, cmd.call_count), (0, 0))
            with shop.begun("/api/mdi", self.MOVE, shop.enter()[1], held=3) as s:          # and when nothing has ended it is
                time.sleep(0.1)
                s.sendall(self.MOVE[-3:])
                self.assertTrue(s.recv(400).startswith(b"HTTP/1.1 200 "))
            self.assertEqual(move.call_count, 1)

    def test_a_part_of_a_request_does_nothing_and_does_not_stay(self):
        shop = Shop(self, word=WORD)
        cookie = shop.enter()[1]
        with mock.patch.object(shop.app, "mdi_action", return_value={"ok": True}) as move, mock.patch.object(shop.app, "command", return_value={"ok": True}) as cmd:
            for path, body in (("/api/mdi", self.MOVE + b"   "), ("/api/cmd", b'{"cmd": "power"}' + b" " * 5000), ("/api/cmd", b'{"cmd": "power"}   ')):
                with shop.begun(path, body, cookie, held=3) as s:
                    s.shutdown(socket.SHUT_WR)
                    self.assertEqual(s.recv(400), b"", path)
            with mock.patch.object(shop.srv.RequestHandlerClass, "timeout", 0.3), shop.begun("/api/mdi", self.MOVE, cookie, held=3) as s:
                self.assertEqual(s.recv(400), b"")          # the service ends it by itself
            self.assertEqual((move.call_count, cmd.call_count), (0, 0))
            with shop.begun("/api/cmd", b'{"cmd": "estop"}   ', held=3) as s:              # a stop is one as soon as it can be read as one
                s.shutdown(socket.SHUT_WR)
                self.assertTrue(s.recv(400).startswith(b"HTTP/1.1 200 "))
            self.assertEqual(cmd.call_args.args, ("estop", None))
        self.assertLessEqual(login.Gate.timeout, 60)
        with mock.patch.object(login, "MOST", 1000):
            self.assertEqual(shop.ask("POST", "/api/part", {"x": "y" * 2000}, cookie=cookie)[0], 413)


    def test_a_long_answer_to_a_slow_reader_is_not_cut_off(self):
        shop = Shop(self, word=WORD)
        with mock.patch.object(shop.srv.RequestHandlerClass, "timeout", 0.4), mock.patch.object(shop.app, "tools_dict", return_value={"x": "y" * 30_000_000}), socket.socket() as s:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 65536)
            s.settimeout(20)
            s.connect(("127.0.0.1", shop.port))
            s.sendall(f"GET /api/tools HTTP/1.1\r\nHost: 127.0.0.1:{shop.port}\r\nConnection: close\r\n\r\n".encode())
            time.sleep(1.0)
            n = 0
            while got := s.recv(1 << 20):
                n += len(got)
        self.assertGreater(n, 30_000_000)


class ManyConnections(unittest.TestCase):
    def test_a_page_that_is_opened_now_can_stop_the_machine_whoever_holds_connections(self):
        shop = Shop(self, word=WORD)
        with mock.patch.dict(connections.Server.MOST, {connections.HERE: 12}):
            shop.srv._part = 1.0
            page = http.client.HTTPConnection("127.0.0.1", shop.port, timeout=20)
            self.addCleanup(page.close)
            page.request("GET", "/api/events")
            stream = page.getresponse()
            before = http.client.HTTPConnection("127.0.0.1", shop.port, timeout=20)         # what the page keeps for its next request
            self.addCleanup(before.close)
            before.request("GET", "/api/login")
            before.getresponse().read()
            idle = []
            self.addCleanup(lambda: [s.close() for s in idle])
            for _ in range(60):
                idle.append(socket.create_connection(("127.0.0.1", shop.port), timeout=20))
            for _ in range(5):
                t = time.monotonic()
                self.assertEqual(shop.ask("POST", "/api/cmd", {"cmd": "estop"})[0], 200)
                self.assertLess(time.monotonic() - t, 10)
            end = time.monotonic() + 20
            while len(shop.srv._open) > 12 and time.monotonic() < end:
                time.sleep(0.05)
            self.assertLessEqual(len(shop.srv._open), 12)
            self.assertEqual(idle[0].recv(1), b"")                  # the one that was quiet the longest went first
            self.assertTrue(stream.fp.readline())                   # and the page that was watching goes on watching
            before.request("POST", "/api/cmd", '{"cmd": "estop"}', {"Content-Type": "application/json"})
            self.assertEqual(before.getresponse().status, 200)
        for s in idle:
            s.close()

    def test_nobody_on_the_network_pushes_out_others_or_the_machine_itself(self):
        class Quiet(connections.Server):
            def __init__(self):
                self._open, self._open_lock, self._part = {}, threading.Lock(), 1.0

        class Sock:
            told = False

            def shutdown(self, _how):
                self.told = True
        srv = Quiet()

        def comes(whose, busy=False):
            s = Sock()
            self.assertTrue(srv._room(s, whose), whose)
            srv.busy(s, busy)
            return s

        def ends():                     # their threads have closed them
            for s in [s for s, c in srv._open.items() if c.ended]:
                del srv._open[s]
        own, other, proxy = comes(connections.HERE), comes("203.0.113.5"), comes(connections.PASSED_ON)
        for _ in range(300):
            comes("203.0.113.66")
            ends()
        self.assertEqual(sum(c.whose == "203.0.113.66" for c in srv._open.values()), srv.ADDRESS)
        for k in range(40):             # and with many addresses
            for _ in range(50):
                comes(f"198.51.100.{k}")
                ends()
        self.assertEqual(len(srv._open), srv.ALL + 1)
        self.assertEqual((own.told, other.told, proxy.told), (False, False, False))
        # who is being answered goes last
        srv = Quiet()
        busy, quiet = comes("192.0.2.1", busy=True), comes("192.0.2.1")
        for _ in range(srv.ADDRESS - 1):
            comes("192.0.2.1", busy=True)
            ends()
        self.assertEqual((busy.told, quiet.told), (False, True))
        # threads that do not end are not piled up without end
        taken = sum(srv._room(Sock(), "192.0.2.9") for _ in range(500))
        self.assertLessEqual(taken, 2 * srv.ADDRESS)

    def test_whose_a_connection_is(self):
        with connections.Server(("127.0.0.1", 0), None) as srv, socket.create_connection(srv.server_address) as c:
            s, peer = srv.get_request()
            with s:
                self.assertEqual(srv.whose(s, peer), connections.HERE if os.getuid() else connections.PASSED_ON)
                with mock.patch.object(login, "_other_end", return_value=(os.getuid() + 1, "1")):
                    self.assertEqual(srv.whose(s, peer), connections.PASSED_ON)
                self.assertEqual([srv.whose(s, (a, 1)) for a in ("203.0.113.5", "2001:db8::5", "2001:db8::6")], ["203.0.113.5", "2001:db8::/64", "2001:db8::/64"])
            self.assertTrue(c)


class Previews(unittest.TestCase):
    def test_who_only_looks_can_not_keep_the_console_busy(self):
        t = Clock()
        slept = []
        share = login.Share(t, lambda s: (slept.append(s), setattr(t, "t", t.t + s)))
        began, busy = t.t, 0.0
        while t.t < began + 1000:
            with share.turn() as go:
                if go:
                    t.t += 1.0              # what it takes to work it out
                    busy += 1.0
                else:
                    t.t += 0.5
        self.assertLessEqual(busy, 201)
        self.assertGreater(busy, 150)
        with share.turn() as go:
            t.t += 3
        with share.turn() as go:
            self.assertFalse(go)                # not for minutes in the queue: it is told
        with share.lock, mock.patch.object(share, "PATIENCE", 0.05), share.turn() as go:
            self.assertFalse(go)

    def test_who_runs_the_machine_does_not_wait_for_them(self):
        shop = Shop(self, word=WORD)
        shop.who.share.free_at = shop.clock.t + 50
        name = shop.app.backend.list_catalog()[0].name
        path = "/api/catalog/preview?name=" + name
        looks, runs = shop.ask("GET", path)[2], shop.ask("GET", path, cookie=shop.enter()[1])[2]
        self.assertEqual((looks["ok"], "try again" in looks["error"], runs["ok"]), (False, True, True))
        shop.who.share.free_at = 0.0
        self.assertTrue(shop.ask("GET", path)[2]["ok"])


class FirstStart(unittest.TestCase):
    def test_a_real_machine_does_nothing_before_a_password_is_set(self):
        shop = Shop(self)
        self.assertEqual(shop.ask("GET", "/api/login")[2] | {"here": 0}, {"set": False, "real": True, "may": "look", "here": 0, "looking": "free", "broken": False, "in": False})
        for path in routes("POST"):
            code, _h, got = shop.ask("POST", path, {"cmd": "cycle_start", "action": "run", "cmd ": 1})
            self.assertEqual((code, got["message"]), (401, login.NOT_SET), path)
        self.assertEqual(shop.enter()[0], 409)

    def test_a_machine_that_cannot_move_asks_nobody(self):
        shop = Shop(self, real=False)
        self.assertEqual(shop.may(), "run")
        self.assertEqual(shop.ask("POST", "/api/cmd", {"cmd": "power"})[2]["message"], "POWER OFF")
        shop.app.tick_once()
        self.assertTrue(shop.ask("GET", "/api/events")[2].startswith(b"data: {"))         # nothing about a login in the stream
        shop.who.change(run=login._record(WORD))
        self.assertEqual((shop.may(), shop.ask("POST", "/api/cmd", {"cmd": "power"})[0]), ("look", 401))

    def test_it_is_set_at_the_machine_only(self):
        shop = Shop(self)
        new = {"action": "set", "password": NEWWORD}
        # a program of the same account that is no browser: so does a tunnel look that somebody opened (ssh -R, socat)
        self.assertEqual((shop.ask("GET", "/api/login")[2]["here"], shop.ask("POST", "/api/login", new)[0], shop.path.exists()), (False, 403, False))
        self.enterContext(mock.patch.object(login, "_is_browser", return_value=True))
        with mock.patch.object(login, "_other_end", return_value=(os.getuid() + 1, "1")):              # a proxy on this computer, with an account of its own
            self.assertEqual(shop.ask("POST", "/api/login", new)[0], 403)
        with mock.patch.object(login, "_other_end", return_value=(None, "")):                         # nobody knows whose it is
            self.assertEqual(shop.ask("POST", "/api/login", new)[0], 403)
        for more in ({"X_Forwarded_For": "127.0.0.1"}, {"X_Real_IP": "127.0.0.1"}, {"Forwarded": "for=127.0.0.1"}, {"Via": "1.1 x"}, {"X_Forwarded_Proto": "https"}, {"Host": "shop-pc:80"},
                     {"Host": f"203.0.113.9:{shop.port}"}, {"Origin": "http://203.0.113.9"}, {"Host": ""}):
            self.assertEqual(shop.ask("POST", "/api/login", new, **more)[0], 403, more)
            self.assertFalse(shop.path.exists())
        with mock.patch.object(login, "_loopback", side_effect=lambda a: a != "127.0.0.1"):       # another computer
            self.assertEqual(shop.ask("POST", "/api/login", new)[0], 403)
        for bad in ("", "short", "aaaaaaaaaaaa", None, 12345678, ["a"], "tab\there and more", "x" * 300):
            self.assertEqual(shop.ask("POST", "/api/login", {"action": "set", "password": bad})[0], 400, bad)
        self.assertFalse(shop.path.exists())
        if os.getuid() == 0:
            self.skipTest("as root no connection is known to be this account's own")
        self.assertTrue(shop.ask("GET", "/api/login")[2]["here"])
        code, h, got = shop.ask("POST", "/api/login", new)
        self.assertEqual((code, got["may"]), (200, "run"))
        cookie = h["Set-Cookie"].split(";")[0]
        self.assertEqual(shop.ask("POST", "/api/cmd", {"cmd": "power"}, cookie=cookie)[0], 200)
        # changing it takes the one from before, and ends what was open
        self.assertEqual(shop.ask("POST", "/api/login", {**new, "password": WORD}, cookie=cookie)[0], 403)
        self.assertEqual(shop.ask("POST", "/api/login", {**new, "password": WORD, "old": WORD})[0], 403)
        self.assertEqual(shop.ask("POST", "/api/login", {**new, "password": WORD, "old": NEWWORD, "looking": "password"})[0], 200)
        self.assertEqual((shop.may(cookie), shop.enter(NEWWORD)[0], shop.enter(WORD)[0], shop.who.kept().looking), ("", 403, 200, "password"))


class Sessions(unittest.TestCase):
    def test_the_cookie(self):
        shop = Shop(self, word=WORD)
        got = shop.ask("POST", "/api/login", {"password": WORD})[1]["Set-Cookie"]
        self.assertRegex(got, rf"^mill_login_{shop.port}=[\w-]{{43}}; Path=/; Max-Age=43200; HttpOnly; SameSite=Strict$")
        self.assertTrue(shop.ask("POST", "/api/login", {"password": WORD}, X_Forwarded_Proto="https")[1]["Set-Cookie"].endswith("; HttpOnly; SameSite=Strict; Secure"))
        a, b = shop.enter()[1], shop.enter()[1]
        self.assertNotEqual(a, b)
        self.assertEqual([shop.may(q) for q in (a, b, a[:-1], a + "x", "x; " + a + "; y=1", a.replace(str(shop.port), "1"), "")], ["run", "run", "look", "look", "run", "look", "look"])
        self.assertNotIn(a.split("=")[1].encode(), b"".join(shop.who.sessions))             # what is kept is only good for comparing

    def test_it_ends_unused_and_in_the_end(self):
        shop = Shop(self, word=WORD, looking="password")
        c = shop.enter()[1]
        for _ in range(5):
            shop.clock.t += 1.9 * 3600
            self.assertEqual(shop.ask("POST", "/api/cmd", {"cmd": "power"}, cookie=c)[0], 200)      # used
        shop.clock.t += 2 * 3600
        self.assertEqual(shop.may(c), "look")               # not used for two hours: a long cut can still be watched, no more
        self.assertEqual(shop.ask("POST", "/api/cmd", {"cmd": "power"}, cookie=c)[0], 401)
        self.assertEqual(shop.ask("POST", "/api/cmd", {"cmd": "estop"}, cookie=c)[0], 200)
        shop.clock.t += 3600
        self.assertEqual((shop.may(c), shop.who.sessions), ("", {}))
        # looking on is no use of it
        c = shop.enter()[1]
        for _ in range(3):
            shop.clock.t += 0.8 * 3600
            shop.ask("GET", "/api/program", cookie=c)
        self.assertEqual(shop.may(c), "look")

    def test_logging_out_here_and_everywhere(self):
        shop = Shop(self, word=WORD, look=LOOKWORD)
        a, b, look = shop.enter()[1], shop.enter()[1], shop.enter(LOOKWORD)[1]
        code, h, _got = shop.ask("POST", "/api/login", {"action": "logout"}, cookie=a)
        self.assertEqual((code, "Max-Age=0" in h["Set-Cookie"], shop.may(a), shop.may(b)), (200, True, "look", "run"))
        for c in ("", a, look):
            self.assertEqual(shop.ask("POST", "/api/login", {"action": "logout_all"}, cookie=c)[0], 401)
        self.assertEqual(shop.may(b), "run")
        self.assertEqual(shop.ask("POST", "/api/login", {"action": "logout_all"}, cookie=b)[0], 200)
        self.assertEqual((shop.may(b), len(shop.who.sessions)), ("look", 0))
        # another console with the same file: everywhere is there, too
        other = login.Login(shop.app.backend, shop.path)
        c, before = shop.enter()[1], other.kept()
        self.assertEqual(shop.ask("POST", "/api/login", {"action": "logout_all"}, cookie=c)[0], 200)
        after = other.kept()
        self.assertNotEqual(before.id, after.id)            # (each login is good for one id)
        self.assertEqual((before.run, before.looking), (after.run, after.looking))
        # a new password from the command line ends them too, while the service runs
        c = shop.enter()[1]
        login.Login(None, shop.path).change(run=login._record(NEWWORD))
        self.assertEqual((shop.may(c), shop.enter(WORD)[0], shop.enter(NEWWORD)[0]), ("look", 403, 200))

    def test_the_stream_says_it_and_ends(self):
        shop = Shop(self, word=WORD, looking="password")
        shop.app.start()
        cookie = shop.enter()[1]
        c = http.client.HTTPConnection("127.0.0.1", shop.port, timeout=15)
        self.addCleanup(c.close)
        c.request("GET", "/api/events", headers={"Cookie": cookie})
        r = c.getresponse()
        self.assertEqual((r.fp.readline(), json.loads(r.fp.readline()[6:])["may"]), (b"event: login\n", "run"))
        shop.ask("POST", "/api/login", {"action": "logout_all"}, cookie=cookie)
        rest = r.fp.read()                      # to the end: it does end
        self.assertEqual(json.loads(rest.split(b"event: login\ndata: ")[1].split(b"\n")[0])["may"], "")
        self.assertEqual(shop.ask("GET", "/api/events", cookie=cookie)[0], 401)

    def test_the_end_of_a_login_does_nothing_to_a_cut(self):
        shop = Shop(self, word=WORD)
        app = shop.app
        c = shop.enter()[1]
        app.start()
        app.backend.machine_on(True)
        self.assertTrue(shop.ask("POST", "/api/cmd", {"cmd": "home", "value": {"confirm": True}}, cookie=c)[2]["ok"])
        got = shop.ask("POST", "/api/cmd", {"cmd": "cycle_start", "value": {"prog_version": app.backend.program_version()}}, cookie=c)[2]
        self.assertTrue(got["ok"], got)
        time.sleep(0.2)
        self.assertNotEqual(app.backend.poll().interp_state, "IDLE")
        shop.clock.t += 13 * 3600
        shop.who.change()
        self.assertEqual(shop.may(c), "look")
        time.sleep(0.3)
        self.assertNotEqual(app.backend.poll().interp_state, "IDLE")
        self.assertEqual(shop.ask("POST", "/api/cmd", {"cmd": "reset"}, cookie=c)[0], 200)
        self.assertEqual(app.backend.poll().interp_state, "IDLE")

    def test_there_are_never_many(self):
        shop = Shop(self, word=WORD)
        with mock.patch.object(login, "MOST_SESSIONS", 3):
            cookies = []
            for _ in range(5):
                shop.clock.t += 1
                cookies.append(shop.enter()[1])
            self.assertEqual([shop.may(c) for c in cookies], ["look", "look", "run", "run", "run"])
            # who may only look can't push out who works
            shop.who.change(look=login._record(LOOKWORD))
            c = shop.enter()[1]
            for _ in range(5):
                shop.clock.t += 1
                last = shop.enter(LOOKWORD)[1]
            self.assertEqual((shop.may(c), shop.ask("GET", "/api/login", cookie=last)[2]["in"], len(shop.who.sessions)), ("run", True, 3))

    def test_a_password_changed_while_somebody_logs_in_with_the_old_one(self):
        shop = Shop(self, word=WORD)
        real = login._matches

        def slowly(word, rec):
            ok = real(word, rec)
            shop.who.change(run=login._record(NEWWORD))
            return ok
        with mock.patch.object(login, "_matches", side_effect=slowly):
            _code, cookie, _got = shop.enter()
        self.assertEqual(shop.may(cookie), "look")


class Guessing(unittest.TestCase):
    def test_an_address_waits_longer_and_longer(self):
        t = Clock()
        tries = login.Tries(t)
        waits = []
        for _ in range(14):
            waits.append(tries.ask("a", False))
            t.t += waits[-1]
            if waits[-1]:
                self.assertEqual(tries.ask("a", False), 0)
        self.assertEqual(waits[:9], [0, 0, 0, 0, 0, 2, 4, 8, 16])
        self.assertLessEqual(max(waits), 60)
        self.assertEqual(tries.ask("b", False), 0)          # another one is none the worse
        self.assertGreater(tries.ask("a", False), 0)
        tries.right("a", False, True)
        self.assertEqual(tries.ask("a", False), 0)
        t.t += 4000
        tries.ask("c", False)
        self.assertEqual(set(tries.of), {"c"})
        for _ in range(3000):                               # no number gets too big
            t.t += 60
            tries.ask("d", True)

    def test_many_addresses_share_a_limit_and_the_machine_itself_has_its_own(self):
        t = Clock()
        tries = login.Tries(t)
        tries.ask("at work", False)
        tries.right("at work", False, True)
        self.assertEqual(sum(tries.ask(f"n{k}", False) == 0 for k in range(500)), 20)
        t.t += 3600
        self.assertEqual(sum(tries.ask(f"m{k}", False) == 0 for k in range(500)), 20)
        t.t += 15.1
        self.assertEqual(sum(tries.ask(f"o{k}", False) == 0 for k in range(500)), 1)
        self.assertEqual((tries.ask("at work", False), tries.ask("here", True)), (0, 0))
        for _ in range(50):
            tries.ask("here", True)
        self.assertLessEqual(tries.ask("here", True), 5)

    def test_the_password_for_looking_does_not_buy_more_guesses(self):
        t = Clock()
        tries = login.Tries(t)
        for _ in range(4):
            tries.ask("a", False)
        tries.ask("a", False)
        tries.right("a", False, False)
        self.assertEqual(tries.ask("a", False), 0)
        self.assertGreater(tries.ask("a", False), 0)

    def test_over_the_network_nobody_locks_out_who_is_at_the_machine(self):
        shop = Shop(self, word=WORD)
        with mock.patch.object(login, "_other_end", return_value=(None, "")):
            codes = [shop.enter("wrong one", X_Forwarded_For=f"203.0.113.{k}")[0] for k in range(30)]
            self.assertEqual((codes.count(403), codes.count(429)), (20, 10))
            code, _c, got = shop.enter(X_Forwarded_For="203.0.113.77")
            self.assertEqual((code, got["ok"]), (429, False))           # the right one as well: whether it was is not said
            self.assertRegex(got["message"], r"wait \d+ s")
        if os.getuid():
            with mock.patch.object(login, "_is_browser", return_value=True):
                self.assertEqual(shop.enter()[0], 200)
        # the last address is the proxy's word, the ones before it are the visitor's
        shop.clock.t += 3600
        with mock.patch.object(login, "_other_end", return_value=(None, "")):
            codes = [shop.enter("wrong one", X_Forwarded_For=f"198.51.100.{k}, 203.0.113.200")[0] for k in range(8)]
            self.assertEqual(codes, [403] * 5 + [429] * 3)

    def test_a_tunnel_of_the_same_account_is_the_network(self):
        # as ssh -R or socat: from 127.0.0.1, under the service's account, and the stranger behind it writes what he likes
        shop = Shop(self, word=WORD)
        codes = []
        for _ in range(12):
            codes.append(shop.enter("wrong one", Host=f"localhost:{shop.port}")[0])
            shop.clock.t += 1
        self.assertLess(codes.count(403), 9)
        self.assertGreater(shop.enter()[2]["wait"], login.Tries.MOST_HERE)
        self.assertNotIn("this computer", shop.said.getvalue())
        if os.getuid():
            with mock.patch.object(login, "_is_browser", return_value=True):       # the machine's own screen is none the worse
                self.assertEqual(shop.enter()[0], 200)

    def test_many_at_once_are_counted_one_by_one(self):
        shop = Shop(self, word=WORD)
        codes = []
        with mock.patch.object(login, "_other_end", return_value=(None, "")):
            all_ = [threading.Thread(target=lambda: codes.append(shop.enter("wrong one")[0])) for _ in range(24)]
            for q in all_:
                q.start()
            for q in all_:
                q.join()
        self.assertEqual((codes.count(403), codes.count(429)), (5, 19))


class Secrets(unittest.TestCase):
    def test_nothing_secret_is_said_or_written(self):
        shop = Shop(self, word=WORD)
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            cookie = shop.enter()[1]
            wrong = shop.ask("POST", "/api/login", {"password": "wrong and secret"})
            with mock.patch.object(login, "_matches", side_effect=ValueError("wrong and secret")):
                failed = shop.ask("POST", "/api/login", {"password": "wrong and secret"})
            odd = shop.ask("POST", "/api/login", raw='{"password": "wrong and secret"')
        self.assertEqual((wrong[0], failed[0], odd[0]), (403, 500, 400))
        text = shop.said.getvalue() + out.getvalue() + shop.path.read_text() + "".join(json.dumps(q[2]) for q in (wrong, failed, odd))
        self.assertIn("a wrong password from", text)
        for secret in (WORD, "wrong and secret", cookie.split("=")[1]):
            self.assertNotIn(secret, text)

    def test_the_same_password_is_kept_differently_each_time(self):
        with mock.patch.dict(login.COST, LIGHT):
            a, b = login._record(WORD), login._record(WORD)
        self.assertNotEqual((a["salt"], a["hash"]), (b["salt"], b["hash"]))
        self.assertTrue(login._matches(WORD, a) and login._matches(WORD, b) and not login._matches(WORD + " ", a))
        self.assertGreaterEqual(login.COST["n"] * login.COST["p"], 3 << 15)
        self.assertTrue(login._matches("caf\u00e9 au lait", login._record("cafe\u0301 au lait")))        # typed on another keyboard

    def test_the_file_is_the_owners_alone(self):
        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(login.COST, LIGHT), contextlib.redirect_stderr(io.StringIO()) as said:
            path = Path(tmp) / "new" / "login.json"
            old = os.umask(0)
            try:
                login.Login(None, path).change(run=login._record(WORD))
            finally:
                os.umask(old)
            self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
            self.assertEqual([p.name for p in path.parent.iterdir()], ["login.json"])
            path.chmod(0o644)
            self.assertEqual(login.read_kept(path).broken, "")
            self.assertEqual((stat.S_IMODE(path.stat().st_mode), "others could read" in said.getvalue()), (0o600, True))
            path.chmod(0o622)
            self.assertEqual(login.read_kept(path).broken, "others can write it")
            path.chmod(0o600)
            good = path.read_text()
            for bad in ("", "{}", "[]", "null", good[:-20], good.replace('"free"', '"open"'), good.replace(str(LIGHT["n"]), "2"), good.replace(str(LIGHT["n"]), str(1 << 30)),
                        good.replace("12.0", "NaN"), good.replace('"run": {', '"run": null, "was": {'), '{"hours": ' + "[" * 3000):
                path.write_text(bad)
                kept = login.read_kept(path)
                self.assertTrue(kept.set and kept.broken, bad[:60])
            path.unlink()
            self.assertFalse(login.read_kept(path).set)
            real = Path(tmp) / "real.json"
            real.write_text(good)
            path.symlink_to(real)
            self.assertTrue(login.read_kept(path).broken)

    def test_a_file_that_can_not_be_read_for_a_moment_is_read_again(self):
        shop = Shop(self, word=WORD)
        login.Login(None, shop.path).change(run=login._record(NEWWORD))
        with mock.patch.object(login, "_own", side_effect=OSError(24, "Too many open files")):
            self.assertEqual((shop.may(), shop.enter(NEWWORD)[0]), ("", 409))              # closed as long as nobody knows
            self.assertEqual(shop.ask("POST", "/api/cmd", {"cmd": "estop"})[0], 200)
            with self.assertRaises(OSError):
                shop.who.change()                                                           # and nothing is written over it
        self.assertEqual((shop.may(), shop.enter(NEWWORD)[0]), ("look", 200))
        with mock.patch.object(login, "_own", side_effect=AssertionError("read once is enough")):
            self.assertEqual(shop.may(), "look")

    def test_two_that_change_the_file_at_once(self):
        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(login.COST, LIGHT):
            path = Path(tmp) / "login.json"
            login.Login(None, path).change(run=login._record(WORD))
            new, slow = login._record(NEWWORD), login.write_kept

            def slowly(*a):
                time.sleep(0.3)
                slow(*a)
            with mock.patch.object(login, "write_kept", side_effect=slowly):
                a = threading.Thread(target=login.Login(None, path).change)                 # "Log out everywhere", which writes the old password again
                a.start()
                time.sleep(0.1)
                login.Login(None, path).change(run=new)
                a.join()
            self.assertEqual(login.read_kept(path).run, new)

    def test_a_broken_file_lets_nobody_in_and_everybody_stop(self):
        shop = Shop(self, real=False, word=WORD)
        cookie = shop.enter()[1]
        shop.path.write_text("{")
        self.assertEqual((shop.may(cookie), shop.enter()[0]), ("", 409))
        self.assertEqual(shop.ask("POST", "/api/cmd", {"cmd": "power"}, cookie=cookie)[0], 401)
        self.assertEqual(shop.ask("POST", "/api/cmd", {"cmd": "estop"})[0], 200)
        self.assertEqual(shop.ask("POST", "/api/login", {"action": "set", "password": NEWWORD})[0] in (403, 409), True)
        self.assertEqual(shop.ask("GET", "/")[1]["Location"], "/login.html?then=/")


class Connections(unittest.TestCase):
    def raw(self, shop, text: bytes) -> bytes:
        with socket.create_connection(("127.0.0.1", shop.port), timeout=10) as s:
            s.sendall(text)
            s.shutdown(socket.SHUT_WR)
            out = b""
            while got := s.recv(65536):
                out += got
        return out

    def test_no_request_hides_in_another(self):
        shop = Shop(self, word=WORD)
        host = f"Host: 127.0.0.1:{shop.port}\r\n".encode()
        inner = b"GET /api/tools HTTP/1.1\r\n" + host + b"\r\n"
        for head in (b"POST /api/cmd HTTP/1.1\r\n" + host + b"Content-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n", b"GET /api/login HTTP/1.1\r\n" + host + b"Content-Length: %d\r\n\r\n" % len(inner),
                     b"POST /api/cmd HTTP/1.1\r\n" + host + b"Content-Type: application/json\r\nContent-Length: -5\r\n\r\n", b"POST /api/cmd HTTP/1.1\r\n" + host + b"Content-Type: text/plain\r\nContent-Length: %d\r\n\r\n" % len(inner),
                     b"POST /api/login HTTP/1.1\r\n" + host + b"Content-Type: application/json\r\nContent-Length: 90000\r\n\r\n", b"POST /api/cmd HTTP/1.1\r\n" + host + b"Content-Type: application/json\r\nContent-Length: 2\r\nContent-Length: 90\r\n\r\n"):
            self.assertEqual(self.raw(shop, head + inner).count(b"HTTP/1.1 "), 1, head)

    def test_a_big_upload_is_refused_with_an_answer(self):
        shop = Shop(self, word=WORD)
        code, h, got = shop.ask("POST", "/api/part", {"step": {"data": "x" * 6_000_000}})
        self.assertEqual((code, got["login"], h["Connection"]), (401, True, "close"))

    def test_other_web_pages_can_not_log_in_or_out(self):
        shop = Shop(self, word=WORD)
        for more in ({"Origin": "https://evil.example"}, {"Host": "evil.example"}, {"Origin": "null"}, {"Origin": "http://["}):
            self.assertEqual(shop.enter(**more)[0], 403)
        self.assertEqual(shop.enter(Content_Type="text/plain")[0], 415)


class IsThereAMachine(unittest.TestCase):
    SIM = folders.REPO / "linuxcnc/practice-machine"

    def test_the_configurations_of_this_repository(self):
        self.assertTrue(login.Login(make_backend(demo=True)).hardware.there() is False)
        for ini in sorted((folders.REPO / "linuxcnc").glob("*/*.ini")):
            if ini.parent.name != "practice-machine":
                self.assertFalse(hardware.simulated(ini), ini)
        if hardware.LIBRARY.is_dir():
            for ini in sorted(self.SIM.glob("*.ini")):
                self.assertTrue(hardware.simulated(ini), ini)

    def test_the_pretend_probe_is_known_by_what_it_is(self):
        """A script of that name that is another one counts as a machine: it could drive anything."""
        own = (self.SIM / "pretend_probe.py").read_bytes()
        for text, line, simulated in ((own, "python3 pretend_probe.py", True), (own + b"\n# changed\n", "python3 pretend_probe.py", False), (None, "python3 pretend_probe.py", False),
                                      (own, "python3 pretend_probe.py --more", False), (own, "python3 ./pretend_probe.py", False), (own, "python3 other.py", False), (own, "python pretend_probe.py", False)):
            with self.subTest(line=line, same=text == own), tempfile.TemporaryDirectory() as tmp:
                d = Path(tmp)
                if text is not None:
                    (d / "pretend_probe.py").write_bytes(text)
                (d / "own.hal").write_text(f"loadrt trivkins\nloadusr -Wn pretend-probe {line}\n")
                (d / "a.ini").write_text("[EMC]\nMACHINE = my mill (simulator)\n[KINS]\nKINEMATICS = trivkins coordinates=XYZ\n[EMCMOT]\nEMCMOT = motmod\n[HAL]\nHALFILE = own.hal\n")
                self.assertEqual(hardware.simulated(d / "a.ini"), simulated)

    def test_in_doubt_there_is_one(self):
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp)
            (d / "own.hal").write_text("loadrt [KINS]KINEMATICS\nloadrt [EMCMOT]EMCMOT servo_period_nsec=1000000 \\\n num_joints=3\nloadrt pid num_chan=3  # software\nnet a b => c\nsetp pid.0.Pgain 1\naddf pid.0.do-pid-calcs servo-thread\n")
            base = "[EMC]\nMACHINE = my mill (simulator)\n[KINS]\nKINEMATICS = trivkins coordinates=XYZ\n[EMCMOT]\nEMCMOT = motmod\n[HAL]\nHALFILE = own.hal\n"

            def says(more="", hal=None, text=None) -> bool:
                if hal is not None:
                    (d / "more.hal").write_text(hal)
                (d / "x.ini").write_text((text or base) + more)
                return hardware.simulated(d / "x.ini")
            self.assertTrue(says())
            self.assertTrue(says("HALFILE = more.hal\n", "loadrt and2\nsource own.hal\n"))
            # a simulator's file that was made into a mill's, and never got another name
            for hal in ("loadrt hostmot2\nloadrt hm2_eth board_ip=203.0.113.1\n", "loadusr -W lcec_conf ethercat-conf.xml\nloadrt lcec\n", "loadrt hal_parport cfg=378", "  loadusr -Wn vfd wj200_vfd --device /dev/x",
                        "loadrt [HOSTMOT2](DRIVER)", "loadrt \\\n hm2_pci", "source gone.hal", "source ../x.tcl", "loadusr python3 drive.py", "loadrt", "source more.hal", "if x loadrt lcec",
                        "[HAL]HOW stepgen step_type=0", "$HOW stepgen", "run_it"):
                self.assertFalse(says("HALFILE = more.hal\n", hal), hal)
            for more in ("HALFILE = gone.hal\n", "HALFILE = LIB:gone.hal\n", "HALCMD = loadrt lcec\n", "POSTGUI_HALFILE = gone.hal\n", "#INCLUDE more.inc\n", "[APPLICATIONS]\nAPP = drive\n", "[OLD]\nKINEMATICS = trivkins\n",
                         "HALCMD = [HAL]HOW stepgen\n"):
                self.assertFalse(says(more), more)
            self.assertFalse(says(text=base.replace("(simulator)", "")))
            self.assertFalse(says(text=base.replace("trivkins", "mykins")))
            self.assertFalse(says(text=base.replace("HALFILE = own.hal\n", "")))
            self.assertFalse(hardware.simulated(d / "none.ini"))
            self.assertFalse(hardware.simulated(None))

    def test_it_goes_by_the_file_linuxcnc_says_it_runs(self):
        class Lcnc:
            stat = type("S", (), {"ini_filename": ""})()
            ini_path = self.SIM / "practice-machine.ini"            # what the service was started with

            def poll(self):
                return type("St", (), {"backend_name": "linuxcnc"})()
        hw = hardware.Hardware(Lcnc())
        self.assertTrue(hw.there())
        with mock.patch.object(hardware, "simulated", return_value=True) as sim:
            Lcnc.stat.ini_filename = str(self.SIM / "practice-machine.ini")
            self.assertEqual((hw.there(), hw.there(), sim.call_count), (False, False, 1))
            with mock.patch.object(hardware, "AGAIN_S", -1.0):         # started anew with the same INI file and other HAL files
                self.assertEqual((hw.there(), sim.call_count), (False, 2))
        Lcnc.stat.ini_filename = str(folders.REPO / "linuxcnc/convomill-ethercat/convomill-mill.ini")
        self.assertTrue(hw.there())
        self.assertTrue(hardware.Hardware(None).there())
        # who tries a simulator that is taken for a machine reads why
        said = lambda: "\n".join(login.Login(Lcnc(), Path("/nowhere/login.json")).at_start("127.0.0.1"))
        self.assertNotIn("calls itself a simulator", said())
        with tempfile.TemporaryDirectory() as tmp:
            Lcnc.stat.ini_filename = str(Path(tmp) / "x.ini")
            Path(Lcnc.stat.ini_filename).write_text("[EMC]\nMACHINE = shop-sim\n[HAL]\nHALFILE = own.hal\n")
            self.assertIn("calls itself a simulator", said())


class Commands(unittest.TestCase):
    def run_it(self, path, *args, typed="") -> tuple[int, str]:
        r = subprocess.run([sys.executable, str(folders.REPO / "server/server.py"), *args], input=typed, capture_output=True, text=True, timeout=60, env={**os.environ, "DP_WEB_LOGIN": str(path)})
        return r.returncode, r.stdout + r.stderr

    def test_setting_changing_and_removing(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "login.json"
            self.assertIn("No password is set", self.run_it(path, "--login")[1])
            self.assertEqual(self.run_it(path, "--looking", "password")[0], 1)
            self.assertEqual(self.run_it(path, "--set-password", typed="short\n")[0], 1)
            self.assertFalse(path.exists())
            code, said = self.run_it(path, "--set-password", typed=WORD + "\n")
            self.assertEqual(code, 0, said)
            self.assertIn("HTTPS", said)
            self.assertNotIn(WORD, said)
            self.assertEqual(self.run_it(path, "--set-look-password", typed=WORD + "\n")[0], 1)
            self.assertEqual(self.run_it(path, "--set-look-password", "--login-hours", "1", "8", typed=LOOKWORD + "\n")[0], 0)
            kept = login.read_kept(path)
            self.assertTrue(login._matches(WORD, kept.run) and login._matches(LOOKWORD, kept.look))
            self.assertEqual((kept.looking, kept.hours, kept.run["n"]), ("password", (1.0, 8.0), 1 << 15))
            self.assertEqual(self.run_it(path, "--log-out-everybody", "--looking", "free")[0], 0)
            again = login.read_kept(path)
            self.assertEqual((again.looking, again.run, again.id != kept.id), ("free", kept.run, True))
            # who can write the file can always set a new one, also over a broken one
            path.write_text("{")
            self.assertEqual(self.run_it(path, "--set-password", typed=NEWWORD + "\n")[0], 0)
            self.assertTrue(login._matches(NEWWORD, login.read_kept(path).run))
            self.assertEqual((self.run_it(path, "--remove-password")[0], path.exists()), (0, False))

    def test_which_program_is_at_the_other_end(self):
        with socket.create_server(("127.0.0.1", 0)) as srv, socket.create_connection(srv.getsockname()) as c:
            s, peer = srv.accept()
            with s:
                h = type("H", (), {"client_address": peer, "connection": s})()
                uid, inode = login._other_end(peer, s.getsockname())
                self.assertEqual((uid, inode), (os.getuid(), str(os.fstat(c.fileno()).st_ino)))
                self.assertFalse(login._is_browser(h))
                with mock.patch.object(login, "BROWSER", re.compile("python")):
                    self.assertTrue(login._is_browser(h))
        for name, yes in (("firefox-esr", 1), ("chrome", 1), ("WebKitNetworkProcess", 1), ("ssh", 0), ("sshd-session", 0), ("socat", 0), ("nginx", 0), ("caddy", 0), ("cloudflared", 0), ("curl", 0)):
            self.assertEqual(bool(login.BROWSER.search(name)), bool(yes), name)

    def test_the_online_copy_does_not_notice(self):
        code = ("import sys, json; sys.path.insert(0, sys.argv[1]); import host; host.boot()\n"
                "for q in (('GET', '/api/login', ''), ('POST', '/api/cmd', '{\"cmd\": \"power\"}'), ('GET', '/api/ai', '')): print(host.request(*q)[:60])")
        out = subprocess.run([sys.executable, "-c", code, str(folders.REPO / "online-copy")], cwd=ROOT, capture_output=True, text=True, timeout=120, env={**os.environ, "DP_WEB_LOGIN": "/nowhere"}).stdout.splitlines()
        self.assertEqual([json.loads(ln.split(",")[0] + "]")[0] for ln in out], [404, 200, 200], out)          # (404: no sign and no panel)

    def test_the_file_is_found_whatever_home_says(self):
        with mock.patch.dict(os.environ, {"HOME": "/nowhere", "DP_WEB_LOGIN": ""}):
            self.assertNotIn("nowhere", str(login.login_file()))


if __name__ == "__main__":
    unittest.main()
