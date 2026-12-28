"""Tests for the ConvoMill web console service (mock machine, no LinuxCNC, no display)."""
from __future__ import annotations

import dataclasses
import io
import json
import re
import sys
import threading
import time
import unittest
import tempfile
import urllib.error
import unittest.mock
import os
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)

import server  # noqa: E402
from lcnc_backend import MachineState, make_backend  # noqa: E402

# Tests that pose as a real machine must never write the operator's fault log in the home directory.
import tempfile  # noqa: E402
server.FAULT_LOG = Path(tempfile.mkdtemp(prefix="dpweb-test-faults-")) / "convomill-faults.log"


def tick(app, n=1, dt=0.05):
    for _ in range(n):
        app._core_tick(app.backend.poll())
        time.sleep(dt)


def real_backend():
    """The mock machine, reporting itself as LinuxCNC (backend_name "linuxcnc"): for the rules
    that apply only on a real machine. Nothing here talks to LinuxCNC."""
    be = make_backend(demo=True)
    mock_poll = be.poll
    be.poll = lambda: dataclasses.replace(mock_poll(), backend_name="linuxcnc")
    return be


class LiveSimulateGateTests(unittest.TestCase):
    """On a real machine nothing may move while the banner reads SIMULATE."""

    def setUp(self):
        self.app = server.WebConsole(real_backend())
        self.app.command("simulate", False)          # LIVE, whatever the console opens in

    def tearDown(self):
        self.app.stop()

    def _assert_all_motion_blocked(self):
        app = self.app
        before = app.backend.poll()
        tnum = int(app.backend.read_tool_table()[0].tool)
        replies = {
            "mdi": app.mdi_action({"action": "run", "cmd": "G0 X1.25"}),
            "step": app.jog_action({"action": "step", "axis": "X", "dir": 1, "inc": 0.1, "rate": 0.05}),
            "cont": app.jog_action({"action": "cont_start", "axis": "Y", "dir": 1, "rate": 0.05}),
            "go_home": app.jog_action({"action": "go_home"}),
            "home page": app.jog_action({"action": "home", "confirm": True}),
            "home key": app.command("home", {"confirm": True}),
            "tool load": app.tools_action({"action": "load", "tool": tnum}),
            "spindle cw": app.jog_action({"action": "spindle", "dir": "CW"}),
            "spindle ccw": app.jog_action({"action": "spindle", "dir": "CCW"}),
            "coolant": app.jog_action({"action": "coolant", "mode": "MAN"}),
        }
        for name, r in replies.items():
            self.assertFalse(r["ok"], f"{name} was accepted in SIMULATE: {r.get('message')}")
            self.assertIn("SIMULATE", r["message"], name)
        after = app.backend.poll()
        self.assertEqual(after.pos_mach, before.pos_mach)
        self.assertEqual(after.spindle_dir, "STOP")
        self.assertFalse(after.tool_change)
        self.assertEqual(after.interp_state, "IDLE")
        self.assertFalse(app._jog_hold)
        j = app.jog_dict()
        self.assertFalse(j["can_jog"])
        self.assertIn("SIMULATE", j["block_reason"])
        self.assertFalse(j["can_home"])
        self.assertFalse(j["can_spindle_on"])
        m = app.mdi_dict()
        self.assertFalse(m["can_run"])
        self.assertIn("SIMULATE", m["block_reason"])

    def test_tm3_blocks_every_motion_command(self):
        self.assertTrue(self.app.command("simulate", True)["ok"])
        self.assertEqual(self.app.state_dict(self.app.backend.poll())["banner"], "SIMULATE")
        self._assert_all_motion_blocked()

    def test_graphics_mode_in_tm0_blocks_too(self):
        # the banner also reads SIMULATE in TM0 when the core is in GRAPHICS mode
        with self.app.core._lock:
            self.app.core._set_mode("GRAPHICS")
        self.assertEqual(self.app.core.setup_tm, "TM0")
        self.assertEqual(self.app.state_dict(self.app.backend.poll())["banner"], "SIMULATE")
        self._assert_all_motion_blocked()

    def test_live_moves_again(self):
        self.app.command("simulate", True)
        self.assertTrue(self.app.command("simulate", False)["ok"])
        r = self.app.jog_action({"action": "step", "axis": "X", "dir": 1, "inc": 0.1, "rate": 0.05})
        self.assertTrue(r["ok"], r)

    def test_the_state_says_whether_anything_moves(self):
        # (a phone leaves its E-STOP out of the bar only when the state says that nothing does: page/run/stop_shown.js)
        app = server.WebConsole(make_backend(demo=True))
        try:
            says = lambda at: (lambda d: (d["real"], d["moving"], d["coolant"], d["spindle_dir"]))(app.state_dict(app.backend.poll())) if at is None else app._moving(app.backend.poll(), at)  # noqa: E731
            if not app.backend.poll().machine_on:
                app.command("power")
            self.assertEqual(says(None), (False, False, False, "STOP"))
            t = time.monotonic()
            self.assertTrue(app.jog_action({"action": "step", "axis": "X", "dir": 1, "inc": 0.1, "rate": 0.05})["ok"])
            self.assertTrue(says(None)[1])
            self.assertFalse(says(t + 60))                              # it stands again
            self.assertTrue(app.jog_action({"action": "cont_start", "axis": "Y", "dir": 1, "rate": 0.05})["ok"])
            self.assertTrue(says(t + 120))
            app.jog_action({"action": "cont_stop", "axis": "Y"})
            says(t + 121)
            self.assertFalse(says(t + 180))
            app.backend._state.pos_mach = (float("nan"), 0.0, 0.0)       # nobody knows where it is
            self.assertTrue(says(t + 240))
            app.backend._state.pos_mach = (0.0, 0.0, 0.0)
            app.jog_action({"action": "coolant", "mode": "MAN"})
            app.jog_action({"action": "spindle", "dir": "CW"})
            self.assertEqual(says(None)[2:], (True, "CW"))
        finally:
            app.stop()
        # a LinuxCNC whose configuration is not known to move nothing is a real machine
        self.assertTrue(self.app.state_dict(self.app.backend.poll())["real"])

    def test_the_stream_says_when_its_state_is_old(self):
        # (the pings go on while the tick is held up by a long program, or fails: a phone must not take the last state for that of now)
        app = server.WebConsole(make_backend(demo=True))
        srv = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(app))
        srv.daemon_threads = True
        threading.Thread(target=srv.serve_forever, daemon=True).start()

        class Page:
            def __init__(self):
                self.r = urllib.request.urlopen(f"http://127.0.0.1:{srv.server_address[1]}/api/events?changes=1", timeout=8)
                self.s = {}

            def until(self, wanted, seconds=10.0):
                """the seconds it took until the state, put together as the page does it, is as wanted; each state on the way is one of a page"""
                t = time.monotonic()
                while time.monotonic() - t < seconds:
                    if wanted(self.s):
                        return time.monotonic() - t
                    line = self.r.readline()
                    if line.startswith(b"data: {"):
                        self.s = {**self.s, **json.loads(line[6:])}
                raise AssertionError(f"never: fresh {self.s.get('fresh')}, power {self.s.get('machine_on')}")

        try:
            app.command("power")
            on = app.backend.poll().machine_on
            app.start()
            time.sleep(0.3)
            page = Page()
            page.until(lambda s: s.get("fresh") is True and s["machine_on"] is on)
            with app._lock:                                                     # held up, and the power goes over meanwhile
                app.backend._state.machine_on = not on
                self.assertLess(page.until(lambda s: s["fresh"] is False), 3.0)
                self.assertIs(page.s["machine_on"], on)                         # (it can't know: only that it does not)
                late = Page()                                                   # opened now: it does not take the old one for new either
                late.until(lambda s: "machine_on" in s)
                self.assertIs(late.s["fresh"], False)
            for p in (page, late):
                p.until(lambda s: s["fresh"] is True)
                self.assertIs(p.s["machine_on"], not on)                        # never "of now" before the new state is there
            with unittest.mock.patch.object(app, "_collect_faults", side_effect=RuntimeError("odd")), unittest.mock.patch.object(sys, "stderr", io.StringIO()):
                self.assertLess(page.until(lambda s: s["fresh"] is False), 3.0)  # every tick fails: just the same
            page.until(lambda s: s["fresh"] is True)
        finally:
            app.stop()
            srv.shutdown()
            srv.server_close()

    def test_mock_machine_still_jogs_in_simulate(self):
        app = server.WebConsole(make_backend(demo=True))
        try:
            self.assertTrue(app.command("simulate", True)["ok"])
            r = app.jog_action({"action": "step", "axis": "X", "dir": 1, "inc": 0.1, "rate": 0.05})
            self.assertTrue(r["ok"], r)
        finally:
            app.stop()

    def test_tool_change_waiting_in_simulate_shows_and_is_confirmed(self):
        app = self.app
        self.assertTrue(app.command("simulate", True)["ok"])
        app.backend.request_tool_change(5)
        s = app.state_dict(app.backend.poll())
        self.assertEqual((s["banner"], s["state"]), ("TOOL CHANGE", "tc"))
        self.assertIn("T5", s["hint"])
        r = app.command("cycle_start")
        self.assertTrue(r["ok"], r)
        self.assertFalse(app.backend.poll().tool_change, "CYCLE START must confirm the tool change")
        self.assertFalse(app.core.gfx_sim_active, "no dry run may start in place of the confirmation")


def unhome(backend):
    """Put the mock machine in the state after a LinuxCNC start: powered, no axis homed."""
    with backend._lock:
        backend._state.homed = (False, False, False)
        backend._state.all_homed = False


class ReferencingTests(unittest.TestCase):
    """Real machine without home switches: jog slowly to the marks while not referenced, then
    HOME in place, which is asked back on both entry points."""

    def setUp(self):
        self.app = server.WebConsole(real_backend())
        self.app.command("simulate", False)
        unhome(self.app.backend)

    def tearDown(self):
        self.app.stop()

    def test_unreferenced_jog_is_allowed_capped_and_flagged(self):
        app = self.app
        j = app.jog_dict()
        self.assertTrue(j["can_jog"], j["block_reason"])
        self.assertTrue(j["unreferenced"])
        self.assertIn("no travel limits", j["unref_note"])
        self.assertEqual((j["unref_rate_cap"], j["unref_step_cap"]), (server.UNREF_JOG_IPS, server.UNREF_STEP_IN))
        self.assertFalse(j["can_go_home"])
        s = app.state_dict(app.backend.poll())
        self.assertEqual(s["banner"], "NOT REFERENCED")
        self.assertIn("NO TRAVEL LIMITS", s["hint"])

        # a 1 in step at RAPID becomes a 0.1 in step, and says so
        x0 = app.backend.poll().pos_mach[0]
        r = app.jog_action({"action": "step", "axis": "X", "dir": 1, "inc": 1.0, "rate": 1.0})
        self.assertTrue(r["ok"], r)
        self.assertIn("NOT REFERENCED", r["message"])
        self.assertAlmostEqual(app.backend.poll().pos_mach[0] - x0, server.UNREF_STEP_IN, places=6)
        # a short step is not changed
        r = app.jog_action({"action": "step", "axis": "X", "dir": -1, "inc": 0.01, "rate": 0.05})
        self.assertTrue(r["ok"], r)
        self.assertAlmostEqual(app.backend.poll().pos_mach[0] - x0, server.UNREF_STEP_IN - 0.01, places=6)

    def test_unreferenced_continuous_jog_is_slow_and_keeps_the_hold_watchdog(self):
        app = self.app
        r = app.jog_action({"action": "cont_start", "axis": "Y", "dir": -1, "rate": 1.0})
        self.assertTrue(r["ok"], r)
        self.assertAlmostEqual(app.backend._jog_vel[1], -server.UNREF_JOG_IPS, places=6)
        self.assertIn(1, app._jog_hold)
        late = time.monotonic() + server.JOG_HOLD_S + 1.0
        self.assertEqual(app._jog_watchdog(app.backend.poll(), now=late), [1])
        self.assertEqual(app.backend._jog_vel[1], 0.0)

    def test_everything_but_jog_still_needs_homed_axes(self):
        app = self.app
        for name, r in {
            "mdi": app.mdi_action({"action": "run", "cmd": "G0 X1"}),
            "go_home": app.jog_action({"action": "go_home"}),
            "zero": app.jog_action({"action": "zero_axis", "axis": "X"}),
            "cycle_start": app.command("cycle_start"),
        }.items():
            self.assertFalse(r["ok"], name)
            self.assertIn("not homed", r["message"].lower(), name)

    def test_home_key_asks_first_and_homes_only_with_confirm(self):
        app = self.app
        r = app.command("home")
        self.assertFalse(r["ok"])
        self.assertTrue(r["need_confirm"])
        self.assertIn("reference marks", r["message"])
        self.assertNotIn("Already referenced", r["message"])
        self.assertFalse(app.backend.poll().all_homed, "HOME must not act before the answer")
        self.assertFalse(app.command("home", {"confirm": False}).get("ok"))
        self.assertFalse(app.backend.poll().all_homed)
        r = app.command("home", {"confirm": True})
        self.assertTrue(r["ok"], r)
        self.assertTrue(app.backend.poll().all_homed)
        # a second HOME moves machine zero: it is asked again, with the warning
        r = app.command("home")
        self.assertTrue(r["need_confirm"])
        self.assertIn("Already referenced", r["message"])
        self.assertFalse(app.jog_dict()["unreferenced"])

    def test_jog_page_home_asks_first_all_axes_and_one_axis(self):
        app = self.app
        r = app.jog_action({"action": "home"})
        self.assertFalse(r["ok"])
        self.assertTrue(r["need_confirm"])
        self.assertIn("jog", r)
        self.assertFalse(app.backend.poll().all_homed)
        r = app.jog_action({"action": "home", "axis": "Z"})
        self.assertTrue(r["need_confirm"])
        self.assertIn("Is Z on its reference mark?", r["message"])
        self.assertEqual(app.backend.poll().homed, (False, False, False))
        r = app.jog_action({"action": "home", "axis": "Z", "confirm": True})
        self.assertTrue(r["ok"], r)
        self.assertEqual(app.backend.poll().homed, (False, False, True))
        r = app.jog_action({"action": "home", "axis": "Z"})
        self.assertIn("Already referenced", r["message"])
        r = app.jog_action({"action": "home", "confirm": True})
        self.assertTrue(r["ok"], r)
        self.assertTrue(app.backend.poll().all_homed)

    def test_mock_machine_is_unchanged(self):
        app = server.WebConsole(make_backend(demo=True))
        try:
            unhome(app.backend)
            j = app.jog_dict()
            self.assertFalse(j["can_jog"])
            self.assertFalse(j["unreferenced"])
            self.assertFalse(app.jog_action({"action": "step", "axis": "X", "dir": 1, "inc": 0.1, "rate": 0.05})["ok"])
            self.assertEqual(app.state_dict(app.backend.poll())["banner"], "NOT HOMED")
            r = app.command("home")                      # no question on the mock machine
            self.assertTrue(r["ok"], r)
            self.assertTrue(app.backend.poll().all_homed)
        finally:
            app.stop()


class StopChannelTests(unittest.TestCase):
    """On LinuxCNC every stop goes out on the backend's stop channel before the console lock is
    taken, and the jog watchdog does not need that lock. The mock stands in for the backend with a
    stop_now that records each call (and stops the mock's jogs, as the real one stops LinuxCNC's)."""

    def setUp(self):
        be = real_backend()
        self.calls: list[tuple[str, tuple]] = []

        def stop_now(kind, axes=(0, 1, 2)):
            self.calls.append((kind, tuple(axes)))
            if kind == "jog":
                for a in axes:
                    be.jog_stop(a)
            return True

        be.stop_now = stop_now
        self.app = server.WebConsole(be)
        self.app.command("simulate", False)
        unhome(be)
        self.calls.clear()

    def tearDown(self):
        self.app.stop()

    def _hold_console_lock(self):
        """Hold the console lock from another thread, as a slow program load would."""
        got, release = threading.Event(), threading.Event()

        def holder():
            with self.app._lock:
                got.set()
                release.wait(5)

        t = threading.Thread(target=holder, daemon=True)
        t.start()
        self.assertTrue(got.wait(2))
        return release, t

    def _wait_calls(self, n, timeout=1.0):
        end = time.monotonic() + timeout
        while len(self.calls) < n and time.monotonic() < end:
            time.sleep(0.01)

    def test_stops_go_out_while_the_console_lock_is_held(self):
        app = self.app
        release, holder = self._hold_console_lock()
        workers = [threading.Thread(target=f, daemon=True) for f in (
            lambda: app.command("estop"),
            lambda: app.command("motion_stop"),
            lambda: app.command("reset"),
            lambda: app.jog_action({"action": "cont_stop", "axis": "Y"}),
            lambda: app.jog_action({"action": "cont_stop"}),
        )]
        for w in workers:
            w.start()
        self._wait_calls(5)
        try:
            self.assertTrue(holder.is_alive(), "the console lock was let go before the check")
            self.assertCountEqual(self.calls, [("estop", (0, 1, 2)), ("pause", (0, 1, 2)), ("abort", (0, 1, 2)),
                                               ("jog", (1,)), ("jog", (0, 1, 2))])
        finally:
            release.set()
            for w in workers + [holder]:
                w.join(5)

    def test_other_commands_do_not_use_the_stop_channel(self):
        self.app.command("feed", 90)
        self.app.jog_action({"action": "cont_start", "axis": "X", "dir": 1, "rate": 0.05})
        self.assertEqual(self.calls, [])

    def test_jog_heartbeat_does_not_wait_for_the_console_lock(self):
        app = self.app
        self.assertTrue(app.jog_action({"action": "cont_start", "axis": "X", "dir": 1, "rate": 0.05})["ok"])
        release, holder = self._hold_console_lock()
        try:
            out = []
            t = threading.Thread(target=lambda: out.append(app.jog_action({"action": "cont_hold", "axis": "X"})), daemon=True)
            t.start()
            t.join(0.5)
            self.assertEqual(out, [{"ok": True, "held": True}])
        finally:
            release.set()
            holder.join(5)
        app.jog_action({"action": "cont_stop", "axis": "X"})

    def test_watchdog_thread_stops_a_jog_while_the_console_is_busy(self):
        app = self.app
        app.start()
        self.assertTrue(app.jog_action({"action": "cont_start", "axis": "Z", "dir": -1, "rate": 0.05})["ok"])
        self.assertLess(app.backend._jog_vel[2], 0)
        with app._lock:                        # the tick and every command are held up
            end = time.monotonic() + server.JOG_HOLD_S + 1.0
            while ("jog", (2,)) not in self.calls and time.monotonic() < end:
                time.sleep(0.02)
            self.assertIn(("jog", (2,)), self.calls)
            self.assertEqual(app.backend._jog_vel[2], 0.0)
            self.assertNotIn(2, app._jog_hold)
        # once the console is free the tick puts the reason in the log
        end = time.monotonic() + 1.0
        while not any("page stopped holding" in ln for ln in app.core.plc_log) and time.monotonic() < end:
            time.sleep(0.02)
        self.assertTrue(any("Jog Z stopped" in ln for ln in app.core.plc_log), app.core.plc_log)

    def test_motion_stop_reports_ok_when_the_stop_channel_paused_first(self):
        app, be = self.app, self.app.backend
        mock_poll = be.poll
        be.poll = lambda: dataclasses.replace(mock_poll(), interp_state="READING", paused=True)
        r = app.command("motion_stop")
        self.assertEqual(r, {"ok": True, "message": "MOTION STOP"})
        self.assertIn(("pause", (0, 1, 2)), self.calls)

    def test_simulate_stops_a_running_jog(self):
        app = self.app
        self.assertTrue(app.jog_action({"action": "cont_start", "axis": "X", "dir": 1, "rate": 0.05})["ok"])
        self.assertGreater(app.backend._jog_vel[0], 0)
        r = app.command("simulate", True)
        self.assertTrue(r["ok"], r)
        self.assertEqual(list(app.backend._jog_vel[:3]), [0.0, 0.0, 0.0])
        self.assertEqual(app._jog_hold, {})


class RealMachineStartTests(unittest.TestCase):
    """A real machine opens with no program: nothing to cut on the first CYCLE START."""

    def _open(self, **kw):
        app = server.WebConsole(real_backend(), **kw)
        self.addCleanup(app.stop)
        return app

    def test_no_program_is_loaded_and_cycle_start_says_so(self):
        for kw in ({}, {"attach": True}, {"default_program": server.DEFAULT_PROGRAM}):
            app = self._open(**kw)
            st = app.backend.poll()
            self.assertEqual(st.program_file, "", kw)
            self.assertFalse(app.backend.program_info().get("segments"), kw)
            for sim in (False, True):
                app.command("simulate", sim)
                r = app.command("cycle_start")
                self.assertFalse(r["ok"], kw)
                self.assertIn("No program loaded", r["message"], kw)
            self.assertEqual(app.backend.poll().interp_state, "IDLE")
            s = app.state_dict(app.backend.poll())
            self.assertNotIn("CYCLE START", s["hint"])       # the start key is not highlighted
            # the pages still build with nothing loaded
            app.program_dict(); app.editor_dict(); app.status_dict(); app.jog_dict(); app.mdi_dict()
            tick(app, 3, dt=0.01)
            self.assertEqual(app.backend.poll().program_file, "", "the tick must not load the starter")

    def test_a_program_linuxcnc_already_has_is_kept(self):
        be = real_backend()
        ok, msg = be.load_program_text("(KEEP)\nN1(9)M30$\nEND\n", name="KEEP.DP")
        self.assertTrue(ok, msg)
        app = server.WebConsole(be, default_program=server.DEFAULT_PROGRAM)
        self.addCleanup(app.stop)
        self.assertEqual(app.backend.program_info()["title"], "KEEP.DP")

    def test_main_gives_the_demo_program_to_the_demo_only(self):
        src = (folders.REPO / "server/server.py").read_text(encoding="utf-8")
        self.assertIn("default_program=DEFAULT_PROGRAM if args.demo else None", src)


class FaultMessageTests(unittest.TestCase):
    """LinuxCNC error messages reach the state stream with their time and survive RESET."""

    def setUp(self):
        import tempfile
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.app = server.WebConsole(real_backend())
        self.addCleanup(self.app.stop)
        self.assertEqual(self.app._fault_log_path, server.FAULT_LOG)
        self.log = Path(self.tmp.name) / "faults.log"
        self.app._fault_log_path = self.log           # never the operator's real log

    def test_errors_get_a_time_reach_the_state_and_survive_reset(self):
        app = self.app
        n0 = app.state_dict(app.backend.poll())["fault_count"]
        app.backend._record_error("joint 1 following error")
        app.tick_once()
        s = app.state_dict(app.backend.poll())
        self.assertEqual(s["fault_count"], n0 + 1)
        self.assertRegex(s["faults"][-1], r"^\d\d:\d\d:\d\d joint 1 following error$")
        app.tick_once()                                # not counted twice
        self.assertEqual(app.state_dict(app.backend.poll())["fault_count"], n0 + 1)

        app.backend._record_error("Exceeded POSITIVE soft limit on joint 0")   # RESET before any tick
        self.assertTrue(app.command("reset")["ok"])
        self.assertEqual(app.backend.poll().errors, [])
        s = app.state_dict(app.backend.poll())
        self.assertEqual(s["fault_count"], n0 + 2)
        hist = app.status_dict()["fault_history"]
        self.assertTrue(any("following error" in h for h in hist))
        self.assertTrue(any("soft limit" in h for h in hist))
        text = self.log.read_text(encoding="utf-8")
        self.assertRegex(text, r"\d{4}-\d\d-\d\d \d\d:\d\d:\d\d joint 1 following error\n")
        self.assertIn("soft limit", text)

    def test_failed_power_names_the_drive_fault(self):
        app = self.app
        fault = server.DRIVE_FAULT_TEXT + "7500"

        def refuse(_enable=True):
            app.backend._record_error(fault)
            return False
        app.backend.machine_on(False)
        app.backend.machine_on = refuse
        r = app.command("power")
        self.assertFalse(r["ok"])
        self.assertEqual(r["message"], "POWER ON FAILED: " + fault)
        app.backend.machine_on = lambda _e=True: False      # a refusal with no new drive fault
        self.assertEqual(app.command("power")["message"], "POWER ON FAILED (CHECK E-STOP)")

    def test_mock_machine_writes_no_log_file(self):
        app = server.WebConsole(make_backend(demo=True))
        self.addCleanup(app.stop)
        self.assertIsNone(app._fault_log_path)


class ServiceTests(unittest.TestCase):
    def setUp(self):
        self.app = server.WebConsole(make_backend(demo=True))

    def test_state_and_program(self):
        st = self.app.backend.poll()
        s = self.app.state_dict(st)
        for key in ("banner", "state", "hint", "pos_work", "dtg", "pos_mach", "sim", "line", "ngc_line"):
            self.assertIn(key, s)
        p = self.app.program_dict()
        self.assertTrue(p["is_dp"])
        self.assertGreater(len(p["result"]["segments"]), 10)
        seg = p["result"]["segments"][0]
        self.assertIn(seg["type"], ("rapid", "feed"))
        self.assertEqual(len(seg["start"]), 3)
        titles = {e["title"] for e in p["events"].values()}
        self.assertIn("FRAME MILL", titles)
        self.assertTrue(p["dp_to_ngc"])

    def test_banner_rules(self):
        lbl = server.machine_state_label
        base = dict(estop=False, machine_on=True, homed=(True, True, True), all_homed=True)
        self.assertEqual(lbl(MachineState(**{**base, "estop": True}), in_sim=False, sim_active=False, sim_held=False)[1], "estop")
        self.assertEqual(lbl(MachineState(**{**base, "machine_on": False}), in_sim=False, sim_active=False, sim_held=False)[1], "off")
        self.assertEqual(lbl(MachineState(**base), in_sim=True, sim_active=True, sim_held=False), ("SIM RUNNING", "sim"))
        self.assertEqual(lbl(MachineState(**{**base, "interp_state": "READING"}), in_sim=False, sim_active=False, sim_held=False)[1], "run")

    def test_estop_latches_and_power_rearms(self):
        self.assertTrue(self.app.command("estop")["ok"])
        self.assertTrue(self.app.backend.poll().estop)
        self.app.command("estop")                       # a second press must not release it
        self.assertTrue(self.app.backend.poll().estop)
        self.assertTrue(self.app.command("power")["ok"])
        self.assertFalse(self.app.backend.poll().estop)

    def test_simulate_is_tm3_and_runs_event_by_event(self):
        self.assertTrue(self.app.command("simulate", True)["ok"])
        self.assertEqual(self.app.core.setup_tm, "TM3")
        self.assertTrue(self.app.command("cycle_start")["ok"])
        tick(self.app, 20)
        s = self.app.state_dict(self.app.backend.poll())
        self.assertEqual(s["state"], "sim")
        self.assertTrue(s["sim"]["active"])
        self.assertGreater(s["line"], 0)
        self.assertTrue(self.app.command("motion_stop")["ok"])
        self.assertTrue(self.app.state_dict(self.app.backend.poll())["sim"]["held"])
        self.app.command("reset")
        self.assertTrue(self.app.command("simulate", False)["ok"])
        self.assertEqual(self.app.core.setup_tm, "TM0")

    def test_space_bar_pauses_the_simulation_only(self):
        sim = lambda: self.app.state_dict(self.app.backend.poll())["sim"]  # noqa: E731
        self.assertTrue(self.app.command("simulate", False)["ok"])
        self.assertFalse(self.app.command("sim_pause")["ok"])
        self.assertEqual(self.app.backend.poll().interp_state, "IDLE", "space must not start the machine")
        self.assertTrue(self.app.command("simulate", True)["ok"])
        for held in (False, True, False):      # start, pause, go on
            self.assertTrue(self.app.command("sim_pause")["ok"])
            self.assertTrue(sim()["active"])
            self.assertEqual(sim()["held"], held)

    def test_simulation_speed_keeps_tenths(self):
        self.assertTrue(self.app.command("simulate", True)["ok"])
        for pct in (0.1, 3.2, 100, 10000):
            self.assertTrue(self.app.command("feed", pct)["ok"])
            self.assertEqual(self.app.state_dict(self.app.backend.poll())["sim"]["speed"], pct)

    def test_live_cycle_start_moves_and_maps_lines_without_double_map(self):
        self.assertTrue(self.app.command("simulate", False)["ok"])
        self.assertTrue(self.app.command("cycle_start", {"prog_version": self.app.backend.program_version()})["ok"])
        moved = False
        saw_lines = False
        for _ in range(40):
            self.app.backend._last_tick -= 0.08
            st = self.app.backend.poll()
            self.app._core_tick(st)
            d = self.app.state_dict(st)
            if d["ngc_line"] > 0 and d["line"] > 0:
                saw_lines = True
            if any(abs(v) > 1e-4 for v in d["pos_work"]):
                moved = True
                break
        self.assertTrue(moved, "LIVE cycle_start on mock backend should move pos_work")
        self.assertTrue(saw_lines, "LIVE cycle_start should report non-zero ngc_line and DP source line")
        self.assertTrue(self.app.command("reset")["ok"])

    def test_sse_initial_event_has_fresh_timestamp(self):
        import threading
        import time as _time
        from http.server import ThreadingHTTPServer

        srv = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(self.app))
        port = srv.server_address[1]
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        try:
            # Force cached _state_json to have a stale timestamp from 5 minutes ago
            with self.app._cond:
                self.app._state_json = json.dumps({"banner": "READY", "t": round(_time.monotonic() - 300.0, 4)})
                self.app._state_seq = 1
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/events", timeout=3) as resp:
                line = resp.readline().decode("utf-8").strip()
            self.assertTrue(line.startswith("data: "), line)
            payload = json.loads(line[6:])
            self.assertLess(abs(_time.monotonic() - payload["t"]), 2.0)
        finally:
            srv.shutdown()
            srv.server_close()

    def test_overrides_and_unknown(self):
        self.assertTrue(self.app.command("feed", 80)["ok"])
        self.assertEqual(self.app.backend.poll().feed_override, 80)
        self.assertTrue(self.app.command("rapid", 25)["ok"])
        self.assertEqual(self.app.backend.poll().rapid_override, 25)
        self.assertFalse(self.app.command("bogus")["ok"])


class EditorTests(unittest.TestCase):
    def setUp(self):
        import tempfile
        self.tmp = tempfile.TemporaryDirectory()
        self.app = server.WebConsole(make_backend(demo=True, program_dir=self.tmp.name))

    def tearDown(self):
        self.tmp.cleanup()

    def blocks(self, res=None):
        ed = res["editor"] if res else self.app.editor_dict()
        return [(b["seq"], b["event_id"]) for b in ed["blocks"]]

    def test_preview_draws_new_events_while_others_have_errors(self):
        self.assertIsNone(self.app.editor_dict()["preview"])        # same as loaded: no preview
        self.app.edit({"action": "insert", "after_seq": "5", "event_id": "5", "fields": {}})   # broken
        r = self.app.edit({"action": "insert", "after_seq": "7", "event_id": "3",
                           "fields": {"X": "3", "Y": "2", "Z": "-1", "W": "0"}})
        ed = r["editor"]
        self.assertFalse(ed["valid"])
        pv = ed["preview"]
        self.assertTrue(pv["ok"], pv)
        self.assertEqual(len(pv["skipped"]), 1)
        frame_seq = str(r.get("seq"))
        self.assertTrue(pv["seq_to_ngc"].get(frame_seq), (frame_seq, pv["seq_to_ngc"]))
        lines = set(pv["seq_to_ngc"][frame_seq])
        self.assertTrue(any(s["line"] in lines for s in pv["result"]["segments"]))

    def test_prog2_text_check_and_apply(self):
        text = self.app.editor_dict()["text"]
        lines = text.split("\n")
        lines.insert(5, "3 X2 Y1.5 Z-.1 W.1 R.25 F12")      # typed short, after N4
        lines.insert(6, "G01 X1. Y1.")                      # an EIA line
        typed = "\n".join(lines)
        chk = self.app.edit({"action": "check_text", "text": typed})
        self.assertTrue(chk["ok"])
        self.assertTrue(chk["valid"], chk["messages"])
        self.assertEqual(chk["seq_of_line"]["6"], "4.5")    # between N4 and N5
        self.assertNotIn("7", chk["seq_of_line"])           # the EIA line keeps no N
        self.assertTrue(chk["preview"]["ok"], chk["preview"])
        with_bad = typed + "\nfoo bar"
        bad_line = len(with_bad.split("\n"))
        bad = self.app.edit({"action": "check_text", "text": with_bad})
        self.assertIn({"line": bad_line, "level": "error"}, [{"line": m["line"], "level": m["level"]} for m in bad["messages"]])
        r = self.app.edit({"action": "set_text", "text": with_bad})
        self.assertFalse(r["ok"])
        self.assertIn(f"Line {bad_line}", r["message"])
        self.assertEqual(r["editor"]["text"], text)         # nothing changed
        r = self.app.edit({"action": "set_text", "text": typed})
        self.assertTrue(r["ok"], r["message"])
        new = r["editor"]["text"]
        self.assertIn("N4.5(3)X2Y1.5Z-.1W.1R.25F12$", new)
        self.assertIn("\nG01 X1. Y1.\n", new)
        self.assertIn("N4.5(3)X2Y1.5Z-.1W.1R.25F12$", self.app.backend.program_info()["source_text"])
        self.assertEqual(self.app.edit({"action": "set_text", "text": new})["message"], "No change")
        self.assertEqual(self.app.edit({"action": "undo"})["editor"]["text"], text)

    def test_text_typed_for_a_program_that_has_changed_is_refused(self):
        base = self.app.editor_dict()["text"]
        head, _, end = base.rstrip("\n").rpartition("\n")
        typed = f"{head}\nN900(T)NOTE$\n{end}"
        r = self.app.edit({"action": "set_text", "text": f"{head}\nN900(T)OTHER$\n{end}", "base": base})
        self.assertTrue(r["ok"], r["message"])
        now = self.app.editor_dict()["text"]
        r = self.app.edit({"action": "set_text", "text": typed, "base": base})
        self.assertFalse(r["ok"])
        self.assertTrue(r["changed"])
        self.assertEqual(r["editor"]["text"], now)
        # blank lines and spaces at the ends are no change
        self.assertTrue(self.app.edit({"action": "set_text", "text": typed, "base": "\n" + now.replace("\n", " \n\n")})["ok"])

    def test_text_typed_before_a_g_code_file_was_opened_does_not_replace_it(self):
        ed = self.app.editor_dict()
        self.assertEqual(ed["over"], "")
        head, _, end = ed["text"].rstrip("\n").rpartition("\n")
        typed = f"{head}\nN900(T)NOTE$\n{end}"
        ok, msg = self.app.backend.load_program_text("G20\nG0 Z1\nG1 X1 F10\nM2\n", name="PLUG.NGC")
        self.assertTrue(ok, msg)
        self.assertEqual(self.app.editor_dict()["over"], "PLUG.NGC")
        r = self.app.edit({"action": "set_text", "text": typed, "base": ed["text"], "over": ""})
        self.assertTrue(r["changed"])
        self.assertFalse(self.app.backend.program_info()["is_dp"])
        # opened knowingly over it, the text goes in
        r = self.app.edit({"action": "set_text", "text": typed, "base": ed["text"], "over": "PLUG.NGC"})
        self.assertTrue(r["ok"], r["message"])
        self.assertTrue(self.app.backend.program_info()["is_dp"])

    def test_every_sample_program_takes_a_line_and_keeps_the_others(self):
        progs = sorted((folders.ALL_PROGRAMS).glob("*.dp"))
        refused, changed, loaded = [], [], 0
        for p in progs:
            ok, _msg = self.app.backend.load_program_text(p.read_text(encoding="utf-8", errors="replace"), name=p.name)
            self.app._sync_core_from_backend() if hasattr(self.app, "_sync_core_from_backend") else self.app._core_tick(self.app.backend.poll())
            base = self.app.editor_dict()["text"].rstrip("\n")
            if not ok or base.count("\n") < 2:
                continue
            loaded += 1
            head, _, end = base.rpartition("\n")
            r = self.app.edit({"action": "set_text", "text": f"{head}\nN9000(T)NOTE$\n{end}", "base": base})
            if not r["ok"]:
                refused.append((p.name, r["message"]))
                continue
            now = r["editor"]["text"].rstrip("\n").split("\n")
            if [x for x in now if x != "N9000(T)NOTE$"] != base.split("\n"):
                changed.append(p.name)
        self.assertGreater(loaded, 100)
        self.assertEqual((refused, changed), ([], []))

    def test_text_forms_and_names_that_were_taken_for_something_else(self):
        check = lambda text: self.app.edit({"action": "check_text", "text": text, "draw": False})  # noqa: E731
        for line in ("T NEW PART", "N900 T NEW PART", "T HELLO$"):
            r = check(f"(ABC)\nN1(9)M5$\n{line}\nEND")
            self.assertEqual([m for m in r["messages"] if m["level"] == "error" and m["line"] == 3], [], line)
        r = check("")
        self.assertIn("no events", " ".join(m["text"] for m in r["messages"] if m["level"] == "error"))
        for name in ("3", "E", "T", "9"):
            self.assertTrue(self.app.edit({"action": "new", "name": name})["ok"], name)
            base = self.app.editor_dict()["text"].rstrip("\n")
            head, _, end = base.rpartition("\n")
            r = self.app.edit({"action": "set_text", "text": f"{head}\nN900(T)NOTE$\n{end}", "base": base})
            self.assertTrue(r["ok"], (name, r["message"]))
            self.assertEqual(r["editor"]["text"].count("\n"), base.count("\n") + 1 + r["editor"]["text"].endswith("\n"), name)

    def test_where_a_changed_program_goes_on_after_a_tool_is_measured(self):
        two = "(TWO)\nN1(9)E1$\nN2(9)M6T1$\nN3(9)M3S900T1$\nN4(0)X1Y1Z1$\nN5(1)X2Y1F10$\nN6(9)M6T2$\nN7(9)M3S800T2$\nN8(0)X3Y1Z1$\nN9(9)M30$\nEND"
        self.assertTrue(self.app.edit({"action": "set_text", "text": two})["ok"])
        was = str(self.app.backend.program_info()["gcode"])
        line = lambda info: next(s["line"] for s in self.app._program_stops(info) if s["tool"] == 2)  # noqa: E731
        at = line(self.app.backend.program_info())
        for new, same in ((two.replace("N5(1)", "N4.5(T)HELLO$\nN5(1)"), True), (two.replace("X2Y1F10", "X2.1Y1F10"), False), (two.replace("X3Y1", "X3.1Y1"), True)):
            self.assertTrue(self.app.edit({"action": "set_text", "text": new})["ok"])
            info = self.app.backend.program_info()
            self.assertEqual(self.app._same_until(was, at, info, 2), line(info) if same else 0, new)

    def _ready_live(self):
        b = self.app.backend
        self.app.command("simulate", False)
        b.machine_on(True)
        b.home_all()
        return b

    def test_an_edit_over_a_g_code_file_that_can_not_be_loaded_is_not_passed_over(self):
        text = "(REP)\nN1(9)M5$\nN5(1)X1Y1F10$\nN7(1)X2Y1$\nEND"
        self.assertTrue(self.app.edit({"action": "set_text", "text": text})["ok"])
        b = self._ready_live()
        plug = "G20\nG0 Z1\nG1 X1 F10\nM2\n"
        self.assertTrue(b.load_program_text(plug, name="PLUG.NGC")[0])
        self.app.edit({"action": "set_text", "text": text.replace("N5(1)X1Y1F10$\n", "")})        # N7 has no feed now
        self.assertEqual(b.program_info()["title"], "PLUG.NGC")
        r = self.app.command("cycle_start", {"prog_version": b.program_version()})
        self.assertFalse(r["ok"])
        self.assertIn("error", r["message"])
        self.assertIn("error", self.app.state_dict(b.poll())["kept_back"])
        self.assertTrue(b.load_program_text(plug, name="PLUG.NGC")[0])                           # opened again: it can be cut
        self.app._kept_at = -1e9
        self.assertEqual(self.app.state_dict(b.poll())["kept_back"], "")

    def test_going_on_and_simulating_never_start_a_cut(self):
        b = self._ready_live()
        for cmd, value, why in (("cycle_start", {"resume": True}, "nothing to continue"), ("sim_pause", None, "Not in SIMULATE")):
            r = self.app.command(cmd, value)
            self.assertFalse(r["ok"], cmd)
            self.assertIn(why, r["message"])
            self.assertEqual(b.poll().interp_state, "IDLE")

    TWO = "(TWO)\nN1(9)E1$\nN2(9)M6T1$\nN3(9)M3S900T1$\nN4(0)X1Y1Z1$\nN5(1)X2Y1F2$\nN6(9)M6T2$\nN7(9)M3S800T2$\nN8(0)X3Y1Z1$\nN9(9)M30$\nEND"

    def _start(self, **more):
        return self.app.command("cycle_start", {"prog_version": self.app.backend.program_version(), **more})

    def test_switching_the_units_does_not_change_the_size_of_what_is_cut(self):
        b = self._ready_live()
        path = Path(tempfile.mkdtemp()) / "a_long_program_name.dp"
        path.write_text(self.TWO.replace("(TWO)", "(LONG)"), encoding="utf-8")
        self.assertTrue(self.app._load_catalog_file(path)[0])
        size = lambda: max(s.x1 for s in b.program_info()["segments"])  # noqa: E731
        was = size()
        for unit in ("mm", "inch", "mm"):
            self.assertTrue(self.app._set_setup_units(unit)[0])
            r = self._start()
            self.assertAlmostEqual(size(), was, msg=f"{unit} {r}")
            self.app.command("motion_stop")
            self.app.command("reset")

    def test_g_code_without_moves_to_draw_is_what_is_started(self):
        self.assertTrue(self.app.edit({"action": "set_text", "text": self.TWO})["ok"])
        b = self._ready_live()
        self.assertTrue(b.load_program_text("(WARM UP)\nG20\nS500 M3\nG4 P1\nM5\nM2\n", name="WARM.NGC")[0])
        self.assertEqual(self.app.editor_dict()["over"], "WARM.NGC")
        self._start()
        self.assertEqual(b.program_info()["title"], "WARM.NGC")

    def test_a_page_that_is_behind_starts_and_continues_nothing(self):
        self.assertTrue(self.app.edit({"action": "set_text", "text": self.TWO})["ok"])
        b = self._ready_live()
        for value in (None, {}, {"prog_version": 1}, {"prog_version": b.program_version() - 1}, {"resume": True}):
            self.assertFalse(self.app.command("cycle_start", value)["ok"], value)
            self.assertEqual(b.poll().interp_state, "IDLE", value)
        self.assertTrue(self._start()["ok"])
        self.app.command("motion_stop")
        self.assertFalse(self.app._machine_idle(b.poll()))
        for value in (None, {"prog_version": b.program_version()}, {"prog_version": b.program_version() + 77, "tools": True}):
            self.assertFalse(self.app.command("cycle_start", value)["ok"], value)     # it was stopped by somebody
        self.assertTrue(self.app.command("cycle_start", {"resume": True})["ok"])

    def test_a_start_that_loses_the_place_after_measuring_is_asked_for_twice(self):
        self.assertTrue(self.app.edit({"action": "set_text", "text": self.TWO})["ok"])
        b = self._ready_live()
        info = b.program_info()
        self.app._from = {"tool": 2, "line": next(s["line"] for s in self.app._program_stops(info) if s["tool"] == 2), "version": info["version"]}
        r = self._start()
        self.assertFalse(r["ok"])
        self.assertIn("T2", r["message"])
        self.assertTrue(self._start()["ok"])

    def test_program_numbers_do_not_come_again_after_a_restart(self):
        first = make_backend(demo=True).program_version()
        self.assertGreater(first, 1_700_000_000_000)
        self.assertLess(first, 2**53)

    def test_new_and_its_undo_keep_each_programs_units(self):
        core = self.app.core
        core.set_loaded_units("mm")
        self.app.edit({"action": "new", "name": "FRESH"})
        self.assertEqual(core._loaded_units, self.app._units())
        self.app.edit({"action": "undo"})
        self.assertEqual(core._loaded_units, "mm")

    def test_a_program_with_its_own_work_offsets_can_still_be_cut_after_an_edit(self):
        core = self.app.core
        text = "(OFF)\nN1(9)E14$\nN2(0)X1Y1Z1$\nN3(1)X2Y1F10$\nN4(9)M30$\nEND"
        ok, msg = self.app.backend.load_program_text(text, name="OFF.DP", extra_offsets={14: (1.0, 2.0, 0.0)})
        self.assertTrue(ok, msg)
        core._sync_loaded_dp_program(text, "OFF.DP")
        core._loaded_extra_offsets = {14: (1.0, 2.0, 0.0)}
        r = self.app.edit({"action": "set_text", "text": text.replace("N4(9)", "N3.5(T)NOTE$\nN4(9)")})
        self.assertTrue(r["ok"], r["message"])
        self.assertTrue(r["editor"]["valid"], r["editor"]["errors"])
        self.app._kept_at = -1e9
        self.assertEqual(self.app.state_dict(self.app.backend.poll())["kept_back"], "")
        self.assertIn("NOTE", self.app.backend.program_info()["source_text"])

    def test_the_place_after_measuring_moves_with_an_edit_behind_it(self):
        two = "(TWO)\nN1(9)E1$\nN2(9)M6T1$\nN3(9)M3S900T1$\nN4(0)X1Y1Z1$\nN5(1)X2Y1F10$\nN6(9)M6T2$\nN7(9)M3S800T2$\nN8(0)X3Y1Z1$\nN9(9)M30$\nEND"
        self.assertTrue(self.app.edit({"action": "set_text", "text": two})["ok"])
        b = self.app.backend
        info = b.program_info()
        self.app._from = {"tool": 2, "line": next(s["line"] for s in self.app._program_stops(info) if s["tool"] == 2), "version": info["version"]}
        place = lambda: self.app.state_dict(b.poll())["lengths"]["from"]  # noqa: E731
        was = place()
        self.assertEqual(was["tool"], 2)
        self.app.edit({"action": "set_text", "text": two.replace("N5(1)", "N4.5(T)HELLO$\nN5(1)").replace("X3Y1", "X3.5Y1")})
        self.assertEqual((place()["tool"], place()["line"] >= was["line"]), (2, True))
        self.app.edit({"action": "set_text", "text": two.replace("X2Y1", "X2.5Y1")})
        self.assertIsNone(place())

    def test_an_edit_with_an_error_is_told_with_the_state(self):
        text = "(REP)\nN1(9)M5$\nN5(1)X1Y1F10$\nN7(1)X2Y1F10$\nEND"
        self.assertTrue(self.app.edit({"action": "set_text", "text": text})["ok"])
        self.app._kept_at = -1e9
        self.assertEqual(self.app.state_dict(self.app.backend.poll())["kept_back"], "")
        self.app.edit({"action": "set_text", "text": text.replace("N7(1)X2Y1F10$", "N7(3)X2$")})
        self.app._kept_at = -1e9
        self.assertIn("error", self.app.state_dict(self.app.backend.poll())["kept_back"])

    def test_snapshot_has_specs_and_validation(self):
        ed = self.app.editor_dict()
        self.assertEqual(len(ed["events"]), 17)
        frame = next(e for e in ed["events"] if e["id"] == "3")
        self.assertEqual(frame["required"], ["X", "Y", "Z", "W", "R"])   # W: the translator needs the reference plane
        self.assertTrue(ed["valid"])
        self.assertEqual(ed["undo_depth"], 0)

    def test_update_insert_typechange_move_undo(self):
        n5 = next(b for b in self.app.editor_dict()["blocks"] if b["seq"] == "5")
        r = self.app.edit({"action": "update", "seq": "5", "event_id": "3", "fields": {**n5["fields"], "X": "2.5"}})
        self.assertTrue(r["ok"])
        self.assertEqual(next(b for b in r["editor"]["blocks"] if b["seq"] == "5")["fields"]["X"], "2.5")
        self.assertIn("X2.5", self.app.backend.program_info()["source_text"])   # reloaded into the machine
        same = self.app.edit({"action": "update", "seq": "5", "event_id": "3", "fields": {**n5["fields"], "X": "2.5"}})
        self.assertEqual(same["message"], "No change")
        r = self.app.edit({"action": "insert", "after_seq": "5", "event_id": "6", "fields": {"F": "5", "T": "2", "Y": "-2"}})
        self.assertTrue(r["ok"])
        new_seq = r["seq"]
        self.assertIn((new_seq, "6"), self.blocks(r))
        r = self.app.edit({"action": "update", "seq": new_seq, "event_id": "8", "fields": {"L": "1.5"}})
        self.assertIn((new_seq, "8"), self.blocks(r))
        r = self.app.edit({"action": "move", "seq": "5", "dir": -1})
        seqs = [s for s, _ in self.blocks(r)]
        self.assertLess(seqs.index("5"), seqs.index("4"))
        depth = r["editor"]["undo_depth"]
        r = self.app.edit({"action": "undo"})
        self.assertEqual(r["editor"]["undo_depth"], depth - 1)
        seqs = [s for s, _ in self.blocks(r)]
        self.assertLess(seqs.index("4"), seqs.index("5"))

    def test_move_drag_targets(self):
        orig = [s for s, _ in self.blocks({"editor": self.app.editor_dict()})]
        self.assertGreaterEqual(len(orig), 5)
        # Multi-row upward drag: move 4th block before 2nd block in a single undoable step
        src = orig[3]
        tgt = orig[1]
        depth0 = self.app.editor_dict()["undo_depth"]
        r = self.app.edit({"action": "move", "seq": src, "before_seq": tgt})
        self.assertTrue(r["ok"], r.get("message"))
        self.assertEqual(r["seq"], src)
        self.assertIn(f"Moved N{src} before N{tgt}", r["message"])
        self.assertEqual(r["editor"]["undo_depth"], depth0 + 1)
        moved = [s for s, _ in self.blocks(r)]
        self.assertEqual(moved.index(src) + 1, moved.index(tgt))

        # Single UNDO restores the full multi-row move
        u = self.app.edit({"action": "undo"})
        self.assertTrue(u["ok"])
        self.assertEqual([s for s, _ in self.blocks(u)], orig)
        self.assertEqual(u["editor"]["undo_depth"], depth0)

        # Move to end via after_seq
        last = orig[-1]
        r2 = self.app.edit({"action": "move", "seq": orig[1], "after_seq": last})
        self.assertTrue(r2["ok"], r2.get("message"))
        self.assertEqual([s for s, _ in self.blocks(r2)][-1], orig[1])

        # Move by to_index back to index 1
        r3 = self.app.edit({"action": "move", "seq": orig[1], "to_index": 1})
        self.assertTrue(r3["ok"], r3.get("message"))
        self.assertEqual([s for s, _ in self.blocks(r3)], orig)

        # Self and adjacent no-ops do not push undo entries
        depth_noop = r3["editor"]["undo_depth"]
        for req in (
            {"action": "move", "seq": orig[1], "before_seq": orig[1]},
            {"action": "move", "seq": orig[1], "after_seq": orig[1]},
            {"action": "move", "seq": orig[1], "before_seq": orig[2]},
            {"action": "move", "seq": orig[1], "after_seq": orig[0]},
            {"action": "move", "seq": orig[1], "to_index": 1},
        ):
            rn = self.app.edit(req)
            self.assertTrue(rn["ok"], req)
            self.assertEqual(rn["message"], "No change", req)
            self.assertEqual(rn["editor"]["undo_depth"], depth_noop, req)

        # Error cases: missing source, missing target, invalid to_index
        self.assertFalse(self.app.edit({"action": "move", "seq": "999", "before_seq": orig[0]})["ok"])
        self.assertFalse(self.app.edit({"action": "move", "seq": orig[1], "before_seq": "999"})["ok"])
        self.assertFalse(self.app.edit({"action": "move", "seq": orig[1], "after_seq": "999"})["ok"])
        self.assertFalse(self.app.edit({"action": "move", "seq": orig[1], "to_index": "bad"})["ok"])

    def test_missing_fields_reported(self):
        r = self.app.edit({"action": "update", "seq": "5", "event_id": "3", "fields": {"Y": "1.5", "Z": "-0.1"}})
        self.assertTrue(r["ok"])
        self.assertEqual(r["missing_fields"], ["X"])
        self.assertFalse(r["editor"]["valid"])

    def test_validation_problems_attach_to_their_event(self):
        r = self.app.edit({"action": "insert", "after_seq": "7", "event_id": "3", "fields": {"X": "1", "Y": "1", "Z": "-.1"}})
        self.assertTrue(r["ok"])
        blk = next(b for b in r["editor"]["blocks"] if b["seq"] == r["seq"])
        self.assertTrue(any("W is missing" in p for p in blk["problems"]), blk["problems"])
        others = [b for b in r["editor"]["blocks"] if b["seq"] != r["seq"]]
        self.assertFalse(any(b["problems"] for b in others))

    def test_delete_rename_new_save(self):
        r = self.app.edit({"action": "delete", "seq": "8"})
        self.assertNotIn(("8", "0"), self.blocks(r))
        r = self.app.edit({"action": "rename", "name": "bracket1"})
        self.assertEqual(r["editor"]["prog_name"], "BRACKET1")
        r = self.app.edit({"action": "save"})
        self.assertTrue(r["ok"], r["message"])
        saved = Path(self.tmp.name) / "BRACKET1.DP"
        self.assertTrue(saved.is_file())
        r = self.app.edit({"action": "save"})
        self.assertFalse(r["ok"])
        self.assertTrue(r["exists"])
        self.assertTrue(self.app.edit({"action": "save", "overwrite": True})["ok"])
        r = self.app.edit({"action": "new", "name": "x1"})
        self.assertEqual(
            self.blocks(r),
            [("1", "T"), ("2", "9"), ("3", "0"), ("4", "9"), ("5", "9")],
        )
        self.assertEqual(r["editor"]["units"], "inch")
        self.assertTrue(r["editor"]["valid"], r["editor"]["errors"])
        self.assertEqual(r["editor"]["warnings"], [])
        self.assertEqual(self.app.edit({"action": "undo"})["editor"]["prog_name"], "BRACKET1")

    def test_new_starter_valid_in_inch_and_mm_with_zero_warnings(self):
        for u, exp_z, exp_f in (("inch", "0.1", "12.0"), ("mm", "2.5", "300.0")):
            self.assertTrue(self.app.setup_action({"action": "units", "units": u})["ok"])
            r = self.app.edit({"action": "new", "name": f"ST_{u[:2].upper()}"})
            self.assertTrue(r["ok"], r)
            self.assertEqual(
                self.blocks(r),
                [("1", "T"), ("2", "9"), ("3", "0"), ("4", "9"), ("5", "9")],
            )
            ed = r["editor"]
            self.assertEqual(ed["units"], u)
            self.assertTrue(ed["valid"], ed["errors"])
            self.assertEqual(ed["warnings"], [])
            n3 = next(b for b in ed["blocks"] if b["seq"] == "3")
            self.assertEqual(n3["fields"]["Z"], exp_z)
            self.assertEqual(n3["fields"]["F"], exp_f)

    def test_preview_draft_and_insert_before_seq(self):
        before_blocks = self.blocks()
        before_src = self.app.backend.program_info()["source_text"]

        # Valid live draft preview does not mutate core or disk
        pv = self.app.edit({
            "action": "preview",
            "insert": True,
            "after_seq": "7",
            "event_id": "X",
            "fields": {"G": "5", "X": "1", "Y": "1", "Z": "-0.1", "W": "0.1", "L": "1.5", "H": "0.5"},
        })
        self.assertTrue(pv["ok"], pv)
        self.assertGreater(len(pv["result"]["segments"]), 0)
        self.assertEqual(pv["block_ctx"]["tool"], 3)
        self.assertGreater(pv["block_ctx"]["feed"], 0)
        self.assertEqual(self.blocks(), before_blocks)
        self.assertEqual(self.app.backend.program_info()["source_text"], before_src)

        # Geometry issue: slot width H=0.1 narrower than T3 (0.25")
        pv_geom = self.app.edit({
            "action": "preview",
            "insert": True,
            "after_seq": "7",
            "event_id": "X",
            "fields": {"G": "5", "X": "1", "Y": "1", "Z": "-0.1", "W": "0.1", "L": "1.5", "H": "0.1"},
        })
        self.assertTrue(pv_geom["geometry_issues"], pv_geom)

        # Missing tool and missing feed diagnostics before any prep block
        pv_no_ctx = self.app.edit({
            "action": "preview",
            "insert": True,
            "mode": "before",
            "before_seq": "1",
            "event_id": "X",
            "fields": {"G": "5", "X": "1", "Y": "1", "Z": "-0.1", "W": "0.1", "L": "1.5", "H": "0.5"},
        })
        self.assertEqual(pv_no_ctx["block_ctx"]["tool"], 0)
        self.assertEqual(pv_no_ctx["block_ctx"]["feed"], 0)
        issues_low = " ".join(pv_no_ctx["geometry_issues"]).lower()
        self.assertIn("no tool", issues_low)
        self.assertIn("feedrate", issues_low)

        # Insert before_seq="1" places new block at index 0, before N1
        ins0 = self.app.edit({"action": "insert", "before_seq": "1", "event_id": "9", "fields": {"T": "3", "S": "1200", "M": "3"}})
        self.assertTrue(ins0["ok"], ins0)
        seqs0 = [s for s, _ in self.blocks(ins0)]
        self.assertEqual(seqs0[0], ins0["seq"])
        self.assertLess(seqs0.index(ins0["seq"]), seqs0.index("1"))

        # Insert before_seq="5" places new block immediately before N5
        ins5 = self.app.edit({"action": "insert", "before_seq": "5", "event_id": "0", "fields": {"X": "0", "Y": "0"}})
        self.assertTrue(ins5["ok"], ins5)
        seqs5 = [s for s, _ in self.blocks(ins5)]
        self.assertEqual(seqs5.index(ins5["seq"]) + 1, seqs5.index("5"))

    def test_edit_while_running_loads_when_idle(self):
        be = self.app.backend
        be._step = lambda: None         # keep the mock machine busy (it idles itself otherwise)
        with be._lock:
            be._state.interp_state = "READING"
        r = self.app.edit({"action": "update", "seq": "4", "event_id": "0", "fields": {"X": "0.25", "Y": "0.", "Z": "0.5"}})
        self.assertTrue(r["ok"])
        self.assertTrue(r["editor"]["pending_load"])
        self.assertNotIn("X0.25", be.program_info()["source_text"])     # not while running
        with be._lock:
            be._state.interp_state = "IDLE"
        self.app._core_tick(be.poll())
        self.assertFalse(self.app._pending_load)
        self.assertIn("X0.25", be.program_info()["source_text"])        # loaded once idle


class CatalogTests(unittest.TestCase):
    def setUp(self):
        import shutil
        import tempfile
        self.tmp = tempfile.TemporaryDirectory()
        progs = folders.ALL_PROGRAMS
        for name in ("vise_jaw.dp", "convomill_demo.dp"):
            if (progs / name).is_file():
                shutil.copy(progs / name, Path(self.tmp.name) / name.upper())
        (Path(self.tmp.name) / "SQUARE.NGC").write_text("(square test)\nG20 G90\nG0 X0 Y0 Z0.1\nG1 Z-0.1 F10\nG1 X1\nG1 Y1\nG1 X0\nG1 Y0\nG0 Z0.5\nM2\n")
        self.app = server.WebConsole(make_backend(demo=True, program_dir=self.tmp.name))

    def tearDown(self):
        self.tmp.cleanup()

    def test_list_and_preview(self):
        cat = self.app.catalog_list()
        names = {it["name"]: it for it in cat["items"]}
        self.assertIn("SQUARE.NGC", names)
        self.assertEqual(names["SQUARE.NGC"]["kind"], "ngc")
        self.assertEqual(names["SQUARE.NGC"]["title"], "square test")
        p = self.app.catalog_preview("SQUARE.NGC")
        self.assertTrue(p["ok"], p["error"])
        self.assertGreaterEqual(len(p["result"]["segments"]), 5)
        dp = [it for it in cat["items"] if it["kind"] == "dp"]
        if dp:
            self.assertGreater(dp[0]["count"], 0)
            self.assertTrue(self.app.catalog_preview(dp[0]["name"])["lines"])
        self.assertFalse(self.app.catalog_preview("NOPE.DP")["ok"])

    def test_a_price_gets_the_same_of_a_program_whether_it_is_open_or_not(self):
        text = "(BLANKS)\n\nN1(T)POCKET 1$\nN2(9)M3S1000T1$\n\nN3(0)X1.Y1.Z0.5G0$\nN4(1)X2.Y1.F10.$\nN5(9)M30$\nEND\n"
        (Path(self.tmp.name) / "BLANKS.dp").write_text(text, encoding="utf-8")            # (empty lines are not counted by the source map)
        (Path(self.tmp.name) / "BLANKS.cad.json").write_text(json.dumps({"part_cam": {"material": "steel"}, "part_cuts": {"cuts": [{"title": "POCKET 1", "tool": 1, "group": "clear", "rpm": 1000, "choices": [1]}]}}), encoding="utf-8")
        self.app.backend._catalog_cache = None
        for name in ("SQUARE.NGC", "BLANKS.dp"):
            plain, priced = self.app.catalog_preview(name), self.app.catalog_preview(name, True)
            self.assertFalse({"kept", "gcode", "dp_to_ngc"} & set(plain), "the list gets no more than it needs")
            self.assertTrue(self.app.catalog_action({"action": "load", "name": name})["ok"])
            now = self.app.program_dict()
            self.assertEqual(list(now["result"]["segments"]), list(priced["result"]["segments"]))
            self.assertEqual(now["workpiece"], priced["workpiece"])
            self.assertEqual({k: sorted(v) for k, v in now["dp_to_ngc"].items()}, {k: sorted(v) for k, v in priced["dp_to_ngc"].items()})
            told = lambda p: {n: (e["event"], e["title"], [[k, v] for k, _, v in e["words"]]) for n, e in p["events"].items()}  # noqa: E731
            self.assertEqual(told(now), told(priced))
            self.assertEqual(self.app.runs_dict()["now"]["mark"], priced["kept"]["mark"])
        self.assertEqual((priced["kept"]["material"], priced["kept"]["cuts"]), ("steel", [{"title": "POCKET 1", "tool": 1, "group": "clear", "rpm": 1000}]))

    def test_load_edit_and_refusals(self):
        r = self.app.catalog_action({"action": "load", "name": "SQUARE.NGC"})
        self.assertTrue(r["ok"], r["message"])
        self.assertEqual(self.app.backend.program_info()["title"], "SQUARE.NGC")
        self.assertFalse(self.app.catalog_action({"action": "edit", "name": "SQUARE.NGC"})["ok"])   # G-code
        be = self.app.backend
        be._step = lambda: None
        with be._lock:
            be._state.interp_state = "READING"
        r = self.app.catalog_action({"action": "load", "name": "SQUARE.NGC"})
        self.assertFalse(r["ok"])
        self.assertIn("RESET", r["message"])

    # ---- plain G-code typed over
    def _open(self, name="SQUARE.NGC"):
        self.assertTrue(self.app.catalog_action({"action": "load", "name": name})["ok"])
        return self.app.program_dict()["gcode"]

    def _set(self, base, text, title="SQUARE.NGC"):
        return self.app.edit({"action": "set_gcode", "title": title, "base": base, "text": text})

    def test_unsaved_changes_are_asked_about_before_another_program_is_opened(self):
        with tempfile.TemporaryDirectory() as d:
            for name in ("A.dp", "B.dp"):
                (Path(d) / name).write_text(f"({name[0]})\nN1(9)M3S1000T1$\nN2(0)X1.Y1.Z0.5G0$\nN3(9)M30$\nEND\n", encoding="utf-8")
            app = server.WebConsole(server.make_backend(demo=True, program_dir=Path(d)))
            self.addCleanup(app.stop)
            load = lambda name, **o: app.catalog_action({"action": "load", "name": name, **o})  # noqa: E731
            self.assertTrue(load("A.dp", ask_unsaved=True)["ok"])
            self.assertTrue(load("A.dp", ask_unsaved=True)["ok"])
            app._unsaved_edit = lambda: "it has"
            r = load("B.dp", ask_unsaved=True)
            self.assertEqual((r["ok"], r["unsaved"]), (False, True))
            self.assertEqual(app.program_dict()["title"], "A.dp")
            self.assertTrue(load("B.dp")["ok"])                       # they said so, or it is a page that does not ask

    def test_save_puts_the_changed_text_into_its_own_file_and_one_that_came_with_the_page_beside_it(self):
        with tempfile.TemporaryDirectory() as d:
            text = "(LONG_NAME)\nN1(9)M3S1000T1$\nN2(0)X1.Y1.Z0.5G0$\nN3(0)X2.Y1.Z0.5G0$\nN4(9)M30$\nEND\n"
            (Path(d) / "long_name_here.dp").write_text(text, encoding="utf-8")
            app = server.WebConsole(server.make_backend(demo=True, program_dir=Path(d)))
            self.addCleanup(app.stop)
            self.assertTrue(app.catalog_action({"action": "load", "name": "long_name_here.dp"})["ok"])
            self.assertEqual(app.program_dict()["unsaved"], "")
            self.assertEqual(app.catalog_action({"action": "save_open"})["message"], "")            # nothing to save: no file is touched
            self.assertEqual((Path(d) / "long_name_here.dp").read_text(encoding="utf-8"), text)
            self.assertTrue(app.edit({"action": "delete", "seq": "3"})["ok"])
            self.assertEqual(app.program_dict()["unsaved"], "text")
            r = app.catalog_action({"action": "save_open"})
            self.assertEqual((r["ok"], r["name"], app.program_dict()["unsaved"]), (True, "long_name_here.dp", ""))
            self.assertNotIn("X2.", (Path(d) / "long_name_here.dp").read_text(encoding="utf-8"))
            self.assertEqual([p.name for p in Path(d).glob("*.dp")], ["long_name_here.dp"])
            # an example stays as it is
            self.assertTrue(app.edit({"action": "delete", "seq": "2"})["ok"])
            with unittest.mock.patch.object(app, "_file_origin", lambda p: {"example": p.stem == "long_name_here", "other_side": False, "based": ""}):
                r = app.catalog_action({"action": "save_open"})
            self.assertEqual((r["ok"], r["name"]), (True, "long_name_here_2.dp"), r["message"])
            self.assertIn("X1.", (Path(d) / "long_name_here.dp").read_text(encoding="utf-8"))
            self.assertEqual((app.program_dict()["file"], app.program_dict()["unsaved"]), ("long_name_here_2.dp", ""))

    def test_gcode_is_typed_over_checked_saved_and_loaded(self):
        base = self._open()
        r = self._set(base, base.replace("G1 X1\n", "G1 X2\n"))
        self.assertTrue(r["ok"], r["message"])
        self.assertIn("G1 X2\n", (Path(self.tmp.name) / "SQUARE.NGC").read_text())
        p = self.app.program_dict()
        self.assertEqual((p["title"], p["is_dp"]), ("SQUARE.NGC", False))
        self.assertEqual(max(q["end"][0] for q in p["result"]["segments"]), 2)

    def test_gcode_that_cannot_be_read_is_not_saved(self):
        base = self._open()
        r = self.app.edit({"action": "check_gcode", "text": base.replace("X1\n", "X1..5\n")})
        self.assertEqual([(m["line"], m["level"]) for m in r["messages"]], [(5, "error")])
        r = self._set(base, base.replace("X1\n", "X1..5\n"))
        self.assertEqual((r["ok"], r["line"]), (False, 5))
        self.assertEqual(self.app.program_dict()["gcode"].strip(), base.strip())
        self.assertFalse(self._set(base, " \n")["ok"])

    @unittest.skipUnless(server.gcode_text._prefix(), "needs LinuxCNC's interpreter: linuxcnc/get-linuxcnc/setup-rs274.sh")
    def test_gcode_linuxcnc_stops_in_is_not_saved_unless_it_did_before(self):
        base = self._open()
        r = self._set(base, base.replace("G1 X0\n", "G2 X0 Y1 I0.2 J0\n"))
        self.assertEqual((r["ok"], r["line"]), (False, 7))
        self.assertIn("Radius", r["message"])
        # a program that never ran right can still be worked on
        bad = Path(self.tmp.name) / "BAD.NGC"
        bad.write_text("G20 G90\nG1 X1\nG0 Z1\nM2\n")
        base = self._open("BAD.NGC")
        r = self._set(base, base.replace("Z1", "Z2"), "BAD.NGC")
        self.assertTrue(r["ok"], r["message"])
        self.assertIn("as before", r["message"])

    def test_gcode_somebody_else_changed_is_not_written_over(self):
        base = self._open()
        self.assertTrue(self._set(base, base.replace("Y1", "Y2"))["ok"])
        r = self._set(base, base.replace("Y1", "Y3"))
        self.assertEqual((r["ok"], r["changed"]), (False, True))
        f = Path(self.tmp.name) / "SQUARE.NGC"
        now = f.read_text()
        self.assertIn("Y2", now)
        f.write_text(now.replace("Y2", "Y4"))                    # on the disk, not opened again
        self.assertTrue(self._set(self.app.program_dict()["gcode"], now.replace("Y2", "Y5"))["changed"])
        self.assertIn("Y4", f.read_text())

    def test_gcode_is_not_saved_while_it_runs_or_input_is_inhibited(self):
        base = self._open()
        self.app.core.setup_pi = "PI1"
        self.assertIn("inhibited", self._set(base, base.replace("Y1", "Y2"))["message"])
        self.app.core.setup_pi = "PI0"
        self.app.backend._step = lambda: None
        with self.app.backend._lock:
            self.app.backend._state.interp_state = "READING"
        self.assertFalse(self._set(base, base.replace("Y1", "Y2"))["ok"])
        self.assertNotIn("Y2", (Path(self.tmp.name) / "SQUARE.NGC").read_text())

    def test_gcode_made_from_a_conversational_program_is_not_typed_over(self):
        name = next(it["name"] for it in self.app.catalog_list()["items"] if it["kind"] == "dp")
        base = self._open(name)
        r = self._set(base, base + "G0 X1\n", name)
        self.assertEqual((r["ok"], r["changed"]), (False, True))

    def test_gcode_never_turns_into_a_conversational_program(self):
        base = self._open()
        r = self._set(base, "(square test)\n(1)\n" + base)
        self.assertFalse(r["ok"])
        self.assertIn("conversational", r["message"])
        self.assertFalse(self.app.program_dict()["is_dp"])

    def test_a_file_in_another_alphabet_keeps_its_letters(self):
        f = Path(self.tmp.name) / "UMLAUT.NGC"
        f.write_bytes(b"(Fr\xe4sen test)\nG20 G90\nG0 X0 Y0 Z0.1\nG1 Z-0.1 F10\nG1 X1\nG0 Z1\nM2\n")
        base = self._open("UMLAUT.NGC")
        r = self._set(base, base.replace("X1\n", "X2\n"), "UMLAUT.NGC")
        self.assertTrue(r["ok"], r["message"])
        self.assertEqual(f.read_bytes(), b"(Fr\xe4sen test)\nG20 G90\nG0 X0 Y0 Z0.1\nG1 Z-0.1 F10\nG1 X2\nG0 Z1\nM2\n")
        base = self.app.program_dict()["gcode"]
        self.assertEqual((lambda q: (q["ok"], q["line"]))(self._set(base, base.replace("sen test", "sen"), "UMLAUT.NGC")), (False, 1))

    def test_words_only_linuxcnc_knows_are_let_through(self):
        self.assertEqual(server.gcode_text.faults("S1000 M3 $0\nM30\n"), [])
        base = self._open()                                      # but not a move the picture would leave out
        r = self._set(base, base.replace("G1 X1\n", "G1 @[1] ^[0]\n"))
        self.assertEqual((r["ok"], r["line"]), (False, 5))

    def test_an_example_stays_and_a_copy_is_changed(self):
        side = Path(self.tmp.name) / "SQUARE.cad.json"
        side.write_text(json.dumps({"example": True, "units": "inch", "title": "a square"}))
        base = self._open()
        r = self._set(base, base.replace("Y1", "Y2"))
        self.assertEqual((r["ok"], r["name"]), (True, "SQUARE_2.NGC"))
        self.assertNotIn("Y2", (Path(self.tmp.name) / "SQUARE.NGC").read_text())
        self.assertNotIn("example", json.loads((Path(self.tmp.name) / "SQUARE_2.cad.json").read_text()))
        self.assertEqual(self.app.program_dict()["title"], "SQUARE_2.NGC")

    def test_delete_moves_to_deleted(self):
        r = self.app.catalog_action({"action": "delete", "name": "SQUARE.NGC"})
        self.assertTrue(r["ok"], r["message"])
        self.assertFalse((Path(self.tmp.name) / "SQUARE.NGC").exists())
        self.assertTrue((Path(self.tmp.name) / ".deleted" / "SQUARE.NGC").exists())
        self.assertNotIn("SQUARE.NGC", {it["name"] for it in self.app.catalog_list()["items"]})


class DefaultProgramTests(unittest.TestCase):
    def test_opens_with_the_default_catalog_program(self):
        app = server.WebConsole(make_backend(demo=True), default_program=server.DEFAULT_PROGRAM)
        self.assertEqual(server.DEFAULT_PROGRAM, "bearing_seal_housing.dp")
        self.assertEqual(app.backend.program_info()["title"], "bearing_seal_housing.dp")
        self.assertEqual(app.core.prog_name, "BEARING_")
        app.stop()

    def test_the_default_program_drills_what_it_taps_and_cuts_all_the_way_round(self):
        text = (folders.ALL_PROGRAMS / server.DEFAULT_PROGRAM).read_text(encoding="utf-8")
        heads = re.findall(r"\(T\)([A-Z].*?) - \d+\$", text)
        order = [next(i for i, h in enumerate(heads) if h.startswith(w)) for w in ("FACE", "SPOT", "DRILL 0.257", "COUNTERBORE", "BALL MILL", "TAP 5/16-18", "OUTLINE", "FINISH THE OUTLINE")]
        self.assertEqual(order, sorted(order))
        app = server.WebConsole(make_backend(demo=True), default_program=server.DEFAULT_PROGRAM)
        self.addCleanup(app.stop)
        segs = app.program_dict()["result"]["segments"]
        # (the outline is last from the top; then it is turned over, and its back is faced)
        last = next(s["tool"] for s in reversed(segs) if s["tool"] != segs[-1]["tool"])
        self.assertLess(min(s["end"][2] for s in segs if s["tool"] == last), -0.75)
        self.assertRegex(text, r"HOLDING 2 OF 2")
        # the tool's place before the program is only assumed, and in the stock that is faced off: no rapid through it
        self.assertEqual(segs[0]["start"], segs[0]["end"])

    def test_the_new_page_edits_the_program_itself(self):
        static = folders.PAGE_FILES
        page = (folders.REPO / "page/page.html").read_text(encoding="utf-8")
        self.assertNotIn("#prog2", page)
        for need in set(re.findall(r"\$\('(p2-[a-z]+)'\)", (folders.REPO / "page/program/prog2.js").read_text(encoding="utf-8"))):
            self.assertIn(f'id="{need}"', page)

    def test_missing_default_falls_back_to_the_starter(self):
        app = server.WebConsole(make_backend(demo=True), default_program="no_such_program.dp")
        self.assertEqual(app.core.prog_name, "P0000001")
        app.stop()


class WorkpieceAndToolTests(unittest.TestCase):
    def setUp(self):
        import shutil
        import tempfile
        self.tmp = tempfile.TemporaryDirectory()
        progs = folders.ALL_PROGRAMS
        for n in ("ALU2X2FH.dp", "ALU2X2FH.cad.json", "frame_mill.dp"):
            shutil.copy(progs / n, Path(self.tmp.name) / n)
        self.app = server.WebConsole(make_backend(demo=True, program_dir=self.tmp.name))

    def tearDown(self):
        self.tmp.cleanup()

    def test_tool_changes_from_gcode(self):
        g = "G20\nT3 M6 G43 H3\nG0 X1\nM6 T12\n(T5 M6 in a comment)\nT7\n"
        self.assertEqual(server.tool_changes(g), [[2, 3], [4, 12]])

    def test_estimated_workpiece_covers_the_cuts_plus_radius(self):
        p = self.app.program_dict()
        wp = p["workpiece"]
        self.assertTrue(wp["estimated"])
        self.assertEqual(wp["max"][2], 0.0)                      # top at Z0
        cuts = [s for s in p["result"]["segments"] if s["type"] != "rapid"]
        self.assertLessEqual(wp["min"][0], min(min(s["start"][0], s["end"][0]) for s in cuts) - 0.12)
        self.assertEqual(p["tool_table"][3], 0.25)
        self.assertIn([8, 3], p["tool_changes"])

    def test_sidecar_workpiece_and_save_clear(self):
        wp = self.app.catalog_preview("ALU2X2FH.dp")["workpiece"]
        self.assertFalse(wp["estimated"])
        self.assertEqual((wp["min"], wp["max"]), ([0.0, 0.0, -0.5], [2.0, 2.0, 0.0]))
        self.assertGreater(len(wp["edges"]), 10)
        self.assertTrue(self.app.catalog_action({"action": "load", "name": "frame_mill.dp"})["ok"])
        r = self.app.set_workpiece({"min": [-0.5, -0.5, -0.75], "max": [3, 2.5, 0]})
        self.assertTrue(r["ok"], r["message"])
        self.assertFalse(r["program"]["workpiece"]["estimated"])
        self.assertTrue((Path(self.tmp.name) / "frame_mill.cad.json").is_file())
        self.assertFalse(self.app.set_workpiece({"min": [1, 0, 0], "max": [0, 1, 1]})["ok"])
        r = self.app.set_workpiece({"clear": True})
        self.assertTrue(r["program"]["workpiece"]["estimated"])
        self.assertFalse((Path(self.tmp.name) / "frame_mill.cad.json").exists())

    def test_a_metric_workpiece_is_drawn_at_its_size(self):
        """The view is in inches; the form and the .cad.json are in the program's mm."""
        name = "metric_aerospace_rib_g21.dp"
        for f in (name, name.replace(".dp", ".args")):
            (Path(self.tmp.name) / f).write_bytes((folders.ALL_PROGRAMS / f).read_bytes())
        self.assertTrue(self.app.catalog_action({"action": "load", "name": name})["ok"])
        self.assertEqual(self.app._units(), "mm")
        guess = self.app.program_dict()["workpiece"]
        self.assertTrue(guess["estimated"])
        mm = lambda vs: [round(v * 25.4, 4) for v in vs]
        r = self.app.set_workpiece({"min": mm(guess["min"]), "max": mm(guess["max"])})
        for wp in (r["program"]["workpiece"], self.app.catalog_preview(name)["workpiece"]):
            self.assertFalse(wp["estimated"])
            for a, b in zip(wp["min"] + wp["max"], guess["min"] + guess["max"]):
                self.assertAlmostEqual(a, b, 4)
        raw = json.loads((Path(self.tmp.name) / "metric_aerospace_rib_g21.cad.json").read_text(encoding="utf-8"))
        self.assertEqual((raw["units"], raw["stock_bbox"]["x"][0]), ("mm", mm(guess["min"])[0]))
        # an inch form on the same mm file, and an inch file on a metric program
        r = self.app.set_workpiece({"min": [-5, -4, -1], "max": [3, 2, 0], "units": "inch"})
        self.assertEqual([round(v, 4) for v in r["program"]["workpiece"]["min"]], [-5, -4, -1])
        self.assertEqual(server.workpiece_for({"units": "inch", "stock_bbox": [[0, 0, -1], [4, 3, 0]]}, [])["max"], [4.0, 3.0, 0.0])

    def test_workpiece_of_a_catalog_file(self):
        # the CATALOG page shows a file that is not loaded: WORKPIECE saves that file's stock and
        # hands back its preview, and leaves the loaded program alone
        self.assertTrue(self.app.catalog_action({"action": "load", "name": "frame_mill.dp"})["ok"])
        loaded = self.app.program_dict()["workpiece"]
        before = self.app.catalog_preview("ALU2X2FH.dp")["workpiece"]
        self.assertEqual(before["max"], [2.0, 2.0, 0.0])
        r = self.app.set_workpiece({"name": "ALU2X2FH.dp", "min": [-0.5, -0.5, -1], "max": [3, 2.5, 0]})
        self.assertTrue(r["ok"], r["message"])
        self.assertEqual((r["preview"]["workpiece"]["min"], r["preview"]["workpiece"]["max"]), ([-0.5, -0.5, -1.0], [3.0, 2.5, 0.0]))
        self.assertEqual(self.app.catalog_preview("ALU2X2FH.dp")["workpiece"]["max"], [3.0, 2.5, 0.0])
        self.assertEqual(r["program"]["workpiece"]["max"], loaded["max"])
        self.assertFalse((Path(self.tmp.name) / "frame_mill.cad.json").exists())
        self.assertFalse(self.app.set_workpiece({"name": "nope.dp", "min": [0, 0, 0], "max": [1, 1, 1]})["ok"])

    def test_part_script_is_kept_with_the_program(self):
        self.assertTrue(self.app.catalog_action({"action": "load", "name": "frame_mill.dp"})["ok"])
        side = Path(self.tmp.name) / "frame_mill.cad.json"
        p = self.app.part_dict()
        self.assertEqual((p["title"], p["script"], p["units"]), ("frame_mill.dp", "", "inch"))
        r = self.app.set_part({"title": "frame_mill.dp", "script": "part = Box(1, 2, 3)", "setup": "top"})
        self.assertTrue(r["ok"], r["message"])
        self.assertEqual((r["part"]["script"], r["part"]["setup"]), ("part = Box(1, 2, 3)", "top"))
        self.assertTrue(self.app.program_dict()["workpiece"]["estimated"])       # a script alone is no stock block
        # the stock block and the script share the file and leave each other alone
        self.app.set_workpiece({"min": [0, 0, -1], "max": [3, 2, 0]})
        self.assertEqual(self.app.part_dict()["script"], "part = Box(1, 2, 3)")
        self.app.set_part({"title": "frame_mill.dp", "script": "part = Box(4, 5, 6)", "setup": ""})
        self.assertEqual(self.app.program_dict()["workpiece"]["max"], [3.0, 2.0, 0.0])
        self.app.set_workpiece({"clear": True})
        self.assertEqual(self.app.part_dict()["script"], "part = Box(4, 5, 6)")
        # another program was loaded meanwhile, or it is not text: nothing is written
        before = side.read_text(encoding="utf-8")
        self.assertFalse(self.app.set_part({"title": "ALU2X2FH.dp", "script": "x"})["ok"])
        self.assertFalse(self.app.set_part({"title": "frame_mill.dp", "script": None})["ok"])
        self.assertFalse(self.app.set_part({"title": "frame_mill.dp", "script": "x" * 200_001})["ok"])
        self.assertEqual(side.read_text(encoding="utf-8"), before)
        # a file nobody can read is not overwritten
        side.write_text("{broken", encoding="utf-8")
        self.assertFalse(self.app.set_part({"title": "frame_mill.dp", "script": "x = 1"})["ok"])
        self.assertEqual(side.read_text(encoding="utf-8"), "{broken")
        side.write_text(before, encoding="utf-8")
        self.assertTrue(self.app.set_part({"title": "frame_mill.dp", "script": "  "})["ok"])
        self.assertFalse(side.exists())

    def test_a_long_file_name_keeps_its_workpiece_and_part_when_loaded_under_its_short_one(self):
        folder = Path(self.tmp.name)
        (folder / "frame_mill_long_name.dp").write_bytes((folder / "frame_mill.dp").read_bytes())
        self.assertTrue(self.app.catalog_action({"action": "load", "name": "frame_mill_long_name.dp"})["ok"])
        self.app.set_workpiece({"min": [0, 0, -1], "max": [3, 2, 0]})
        self.assertTrue(self.app.set_part({"title": "frame_mill_long_name.dp", "script": "part = Box(1, 2, 3)"})["ok"])
        self.app._pending_load = True
        self.assertTrue(self.app.sync_program_to_backend()[0])                  # what CYCLE START does first
        self.assertEqual(self.app.program_dict()["title"], "FRAME_MI.DP")
        self.assertEqual(self.app.program_dict()["workpiece"]["max"], [3.0, 2.0, 0.0])
        self.assertEqual((self.app.part_dict()["title"], self.app.part_dict()["script"]), ("frame_mill_long_name.dp", "part = Box(1, 2, 3)"))
        self.assertTrue(self.app.set_part({"title": "frame_mill_long_name.dp", "script": "part = Box(3, 2, 1)"})["ok"])
        self.assertFalse((folder / "FRAME_MI.cad.json").exists())
        self.app.set_workpiece({"clear": True})                                # a file with only a part in it goes along too
        # saved under the short name, it takes a copy along and is a program of its own from then on
        self.assertTrue(self.app._save_program(False)["ok"])
        p = self.app.part_dict()
        self.assertEqual((p["title"], p["script"]), ("FRAME_MI.DP", "part = Box(3, 2, 1)"))

    def test_a_program_made_from_the_part(self):
        """The PART page's MAKE PROGRAM: program, part and stock land in the catalog together and are loaded."""
        folder = Path(self.tmp.name)
        self.assertTrue(self.app.catalog_action({"action": "load", "name": "frame_mill.dp"})["ok"])
        gcode = "G20\nG54\nT3 M6 G43 H3\nS1000 M3\nG0 X1 Y1\nG0 Z0.1\nG1 Z-0.5 F5\nG0 Z1\nM30\n"
        make = {"name": "plate_holes", "kind": "ngc", "text": gcode, "units": "inch", "stock": {"min": [0, 0, -1], "max": [6, 4, 0]}}
        req = {"title": "frame_mill.dp", "script": "part = Box(6, 4, 1)", "setup": "top", "cam": {"out": "ngc", "name": "plate_holes"}, "make": make}
        r = self.app.set_part(req)
        self.assertTrue(r["ok"], r["message"])
        self.assertEqual((folder / "plate_holes.ngc").read_text(encoding="utf-8"), server.app_version.stamped(gcode))          # (with the version that made it)
        self.assertEqual((r["part"]["title"], r["part"]["script"], r["part"]["setup"], r["part"]["cam"]["name"]),
                         ("plate_holes.ngc", "part = Box(6, 4, 1)", "top", "plate_holes"))
        wp = self.app.program_dict()["workpiece"]
        self.assertEqual((wp["min"], wp["max"], wp["estimated"]), ([0, 0, -1], [6, 4, 0], False))
        self.assertFalse((folder / "frame_mill.cad.json").exists())                 # the program it was made from is untouched
        # the same name again asks first; another kind of the same name would share its .cad.json
        req["title"] = "plate_holes.ngc"
        again = self.app.set_part(req)
        self.assertEqual((again["ok"], again.get("exists")), (False, True))
        make["overwrite"] = True
        self.assertTrue(self.app.set_part(req)["ok"])
        dp = "(HOLES)\nN2(9)E1$\nN4(9)M6T3$\nN6(9)M3S1000T3$\nN8(0)X25.Y25.Z25.$\nN10(0)X25.Y25.Z-10.W2.5O2.5G1F120.$\nN12(0)G0$\nN14(9)M30$\nEND\n"
        clash = self.app.set_part({**req, "make": {**make, "kind": "dp", "text": dp}})
        self.assertFalse(clash["ok"])
        self.assertNotIn("exists", clash)
        # a metric conversational program is loaded as one
        mm = {**make, "name": "mm_holes", "kind": "dp", "text": dp, "units": "mm", "stock": {"min": [0, 0, -25.4], "max": [152.4, 101.6, 0]}}
        r = self.app.set_part({**req, "make": mm})
        self.assertTrue(r["ok"], r["message"])
        self.assertEqual(self.app._units(), "mm")
        self.assertEqual([round(v, 6) for v in self.app.program_dict()["workpiece"]["max"]], [6, 4, 0])
        # what can't be loaded, or is no program, writes nothing
        before = sorted(p.name for p in folder.iterdir())
        for bad in ({"name": "../x"}, {"name": ""}, {"kind": "py"}, {"text": ""}, {"units": "feet"}, {"stock": None}, {"stock": {"min": [0, 0, 0], "max": [1, 1, 0]}},
                    {"stock": {"min": [0, 0, float("nan")], "max": [1, 1, 1]}}, {"kind": "dp", "text": "(X)\nN2(4)X1.$\nEND\n"}):
            res = self.app.set_part({"title": "mm_holes.dp", "script": "x", "make": {**make, "name": "other", **bad}})
            self.assertFalse(res["ok"], bad)
        self.assertFalse(self.app.set_part({"title": "mm_holes.dp", "script": "x", "make": "yes"})["ok"])
        with unittest.mock.patch.object(server, "PROGRAM_MOST", len(make["text"]) // 2):          # (the online copy takes less than a console)
            long = self.app.set_part({"title": "mm_holes.dp", "script": "x", "make": {**make, "name": "long"}})
        self.assertRegex(long["message"], r"^This program would be 2\.\d times as long as one can be here")
        self.assertFalse(self.app.set_part({"title": "mm_holes.dp", "script": "x", "cam": ["no"]})["ok"])
        self.assertEqual(sorted(p.name for p in folder.iterdir()), before)

    def test_a_mill_with_nothing_loaded_makes_its_first_program_from_a_part(self):
        info = self.app.backend.program_info
        self.app.backend.program_info = lambda: {**info(), "title": ""}
        self.assertFalse(self.app.set_part({"title": "", "script": "part = Box(1, 1, 1)"})["ok"])
        make = {"name": "first", "kind": "ngc", "text": "G20\nG0 X1\nM30\n", "units": "inch", "stock": {"min": [0, 0, -1], "max": [1, 1, 0]}}
        r = self.app.set_part({"title": "", "script": "part = Box(1, 1, 1)", "make": make})
        self.assertTrue(r["ok"], r["message"])
        self.assertTrue((Path(self.tmp.name) / "first.ngc").is_file())

    def test_no_program_from_the_part_while_one_runs(self):
        self.assertTrue(self.app.catalog_action({"action": "load", "name": "frame_mill.dp"})["ok"])
        poll = self.app.backend.poll
        self.app.backend.poll = lambda: dataclasses.replace(poll(), interp_state="READING")
        r = self.app.set_part({"title": "frame_mill.dp", "script": "x", "make": {"name": "a", "kind": "ngc", "text": "M30\n", "units": "inch",
                                                                                "stock": {"min": [0, 0, -1], "max": [1, 1, 0]}}})
        self.assertIn("RESET", r["message"])
        self.assertFalse((Path(self.tmp.name) / "a.ngc").exists())

    def test_the_spindle_limit_comes_from_the_ini(self):
        self.assertEqual(self.app._max_rpm(), 0)
        ini = Path(self.tmp.name) / "mill.ini"
        ini.write_text("[TRAJ]\nSPINDLES = 1\n[SPINDLE_0]\n# the head's top gear\nMIN_FORWARD_VELOCITY = 50\nMAX_FORWARD_VELOCITY = 3750\n[EMCIO]\n", encoding="utf-8")
        self.app.backend.ini_path = ini
        self.assertEqual(self.app._max_rpm(), 3750)

    def test_how_fast_the_machine_moves_comes_from_the_ini(self):
        self.app.backend.ini_path = None
        self.assertIsNone(self.app.machine())
        ini = Path(self.tmp.name) / "fast.ini"
        self.app.backend.ini_path = ini
        ini.write_text("[DISPLAY]\nMAX_LINEAR_VELOCITY = 9\n[TRAJ]\nLINEAR_UNITS = inch\n# MAX_LINEAR_VELOCITY = 4.1667\nMAX_LINEAR_VELOCITY = 1.6667\nMAX_LINEAR_ACCELERATION = 10.0\n[AXIS_X]\nMAX_ACCELERATION = 1\n", encoding="utf-8")
        self.assertEqual(self.app.machine(), {"rapid": 100.002, "accel": 10.0})
        self.assertEqual([self.app.part_dict()["machine"], self.app.tools_dict()["machine"]], [{**self.app.machine(), "change": 2.0}] * 2)
        ini.write_text("[TRAJ]\nLINEAR_UNITS = mm\nMAX_LINEAR_VELOCITY = 50.8\nMAX_LINEAR_ACCELERATION = 254\n", encoding="utf-8")
        self.assertEqual(self.app.machine(), {"rapid": 120.0, "accel": 10.0})
        ini.write_text("[TRAJ]\nLINEAR_UNITS = inch\nMAX_LINEAR_VELOCITY = 1.0\n", encoding="utf-8")
        self.assertIsNone(self.app.machine())
        # the simulator's own
        self.app.backend.ini_path = folders.REPO / "linuxcnc/practice-machine/practice-machine.ini"
        self.assertEqual(self.app.machine(), {"rapid": 60.0, "accel": 10.0})

    def test_the_assistants_script_shows_until_a_part_is_saved(self):
        self.assertTrue(self.app.catalog_action({"action": "load", "name": "ALU2X2FH.dp"})["ok"])
        script = self.app.part_dict()["script"]
        compile(script, "part", "exec")
        self.assertIn("units(\"inch\")\npart = build_part()", script)
        self.assertNotIn("argparse", script)
        self.assertNotIn("def main", script)
        self.assertTrue(self.app.set_part({"title": "ALU2X2FH.dp", "script": "part = Box(1, 1, 1)", "setup": "top"})["ok"])
        self.assertEqual(self.app.part_dict()["script"], "part = Box(1, 1, 1)")
        self.assertEqual(server.assistant_script({"script": "something else"}), "")

    def test_the_newer_of_two_programs_with_one_name_is_listed(self):
        import os
        from lcnc_backend import make_backend as mk
        with tempfile.TemporaryDirectory() as tmp:
            old = os.environ.get("CONVOMILL_VOICE_CONFIG_DIR")
            os.environ["CONVOMILL_VOICE_CONFIG_DIR"] = tmp
            try:
                be = mk(demo=True)
                mine = Path(tmp) / "programs" / "ALU2X2FH.dp"
                mine.parent.mkdir()
                mine.write_text("(MINE)\nEND\n", encoding="utf-8")
                pick = lambda: [p for p in be.list_catalog() if p.stem.upper() == "ALU2X2FH"]  # noqa: E731
                self.assertEqual(pick(), [mine])
                os.utime(mine, (1, 1))
                self.assertEqual([p.parent for p in pick()], [Path(be.program_dir)])
            finally:
                os.environ.pop("CONVOMILL_VOICE_CONFIG_DIR", None) if old is None else os.environ.__setitem__("CONVOMILL_VOICE_CONFIG_DIR", old)

    def test_part_script_outlives_a_new_model_of_the_program(self):
        from lcnc_backend import load_cad_sidecar, save_cad_sidecar
        self.assertTrue(self.app.catalog_action({"action": "load", "name": "ALU2X2FH.dp"})["ok"])
        self.assertTrue(self.app.set_part({"title": "ALU2X2FH.dp", "script": "part = Box(1, 1, 1)", "setup": "top"})["ok"])
        prog = Path(self.tmp.name) / "ALU2X2FH.dp"
        self.assertIsNotNone(save_cad_sidecar(prog, {"name": "ALU2X2FH", "script": "the assistant's own"}))
        raw = json.loads((Path(self.tmp.name) / "ALU2X2FH.cad.json").read_text(encoding="utf-8"))
        self.assertEqual((raw["part_script"], raw["part_setup"], raw["script"]), ("part = Box(1, 1, 1)", "top", "the assistant's own"))
        self.assertIsNotNone(load_cad_sidecar(prog))

    def test_every_event_line_is_decoded(self):
        # the highlight and listing need an event for each N line, even when the core writes
        # the words in another order than the file (circle mill: R before Z in the file)
        import re
        import shutil
        progs = folders.ALL_PROGRAMS
        missing = {}
        for src in sorted(progs.glob("*.dp")):
            shutil.copy(src, Path(self.tmp.name) / src.name)
            if not self.app.catalog_action({"action": "load", "name": src.name})["ok"]:
                continue
            p = self.app.program_dict()
            want = {i for i, t in enumerate(p["lines"], 1) if re.match(r"\s*N\d+\s*\(", t)}
            got = {int(k) for k in p["events"]}
            if want - got:
                missing[src.name] = sorted(want - got)
        self.assertEqual(missing, {})

    def test_delete_takes_the_sidecar_along(self):
        self.assertTrue(self.app.catalog_action({"action": "delete", "name": "ALU2X2FH.dp"})["ok"])
        trash = Path(self.tmp.name) / ".deleted"
        self.assertTrue((trash / "ALU2X2FH.dp").is_file())
        self.assertTrue((trash / "ALU2X2FH.cad.json").is_file())


class ToolLengthTests(unittest.TestCase):
    """Zero with the first tool, cut, touch off the second at its change, go on from there."""
    NGC = "G17 G40 G80 G90 G94\nG20\nT7 M6 G43 H7\nS2000 M3\nG0 X1 Y1\nG0 Z0.1\nG1 Z-0.1 F600\nG0 Z0.1\nT2 M6 G43 H2\nS3000 M3\nG0 X2 Y1\nG1 Z-0.2 F600\nG0 Z0.1\nM30\n"

    def setUp(self):
        self.be = make_backend(demo=True)
        self.svc = server.WebConsole(self.be)
        self.assertTrue(self.be.load_program_text(self.NGC, name="TWO.ngc")[0])

    def state(self):
        return self.svc.state_dict(self.be.poll())

    def until(self, done):
        end = time.monotonic() + 8
        while time.monotonic() < end:
            s = self.state()
            if done(s):
                return s
            time.sleep(0.01)
        self.fail(f"never came: {s['interp']} {s['line']} {s['lengths']}")

    def start(self, **kw):
        return self.svc.command("cycle_start", {"prog_version": self.state()["prog_version"], "tools": True, **kw})

    def test_the_raw_top_is_touched_and_z_is_where_the_program_has_it(self):
        self.be._state.pos_mach = (0.0, 0.0, -3.0)
        self.be._update_work()
        self.assertTrue(self.svc.setup_action({"action": "tool_zero", "tool": 7, "at": 0.02})["ok"])
        s = self.state()
        self.assertEqual((s["lengths"]["known"], s["pos_work"][2]), ([7], 0.02))
        # the same for the zero of another vise, which is not in use
        self.assertTrue(self.svc.setup_action({"action": "zero_axis", "axis": "Z", "index": 2, "at": 0.02})["ok"])
        rows = self.svc._read_wcs_table(self.be.poll())
        self.assertAlmostEqual(rows[1]["z"], rows[0]["z"], places=4)
        self.assertEqual(self.state()["wcs"], "G54")
        self.assertFalse(self.svc.setup_action({"action": "zero_axis", "axis": "Z", "at": "x"})["ok"])

    def test_the_whole_way(self):
        act = lambda **r: self.svc.setup_action(r)  # noqa: E731
        self.assertEqual(self.state()["lengths"]["known"], [])
        self.be._state.pos_mach = (0.0, 0.0, -3.0)
        self.assertTrue(act(action="tool_zero", tool=7)["ok"])
        s = self.state()
        self.assertEqual((s["tool"], s["lengths"]["known"], s["pos_work"][2]), (7, [7], 0))
        self.assertTrue(self.start()["ok"])
        s = self.until(lambda s: s["tool_change"])
        self.assertEqual((s["tool_change_number"], s["lengths"]["known"]), (2, [7]))
        self.assertTrue(act(action="tool_stop")["ok"])
        s = self.state()
        self.assertEqual((s["interp"], s["tool"], s["lengths"]["from"], s["lengths"]["known"]), ("IDLE", 2, {"tool": 2, "line": 9}, []))
        self.be._state.pos_mach = (0.0, 0.0, -2.4)           # it is 0.6 longer: it touches that much higher
        self.be._update_work()
        self.assertTrue(act(action="tool_measure", tool=2, at=0)["ok"])
        s = self.state()
        self.assertEqual((s["lengths"]["known"], s["pos_work"][2]), ([2], 0))
        self.assertTrue(self.start(**{"from": 9})["ok"])
        seen = []
        self.until(lambda s: seen.append((s["ngc_line"], s["pos_mach"][2])) or s["interp"] == "IDLE")
        lines = [n for n, _ in seen if n]
        self.assertGreaterEqual(min(lines), 9)
        self.assertAlmostEqual(min(z for _, z in seen), -2.6, delta=0.02)     # 0.2 below where it touched

    def test_a_run_given_up_can_start_again_at_its_tool(self):
        self.assertTrue(self.be.load_program_text(self.NGC.replace("G1 Z-0.2 F600", "G1 Z-0.2 F10"), name="SLOW.ngc")[0])
        self.assertTrue(self.svc.setup_action({"action": "tool_holders", "on": True})["ok"])
        for t in (7, 2):
            self.assertTrue(self.svc.setup_action({"action": "tool_trust", "tool": t})["ok"])
        self.assertEqual(self.state()["lengths"]["known"], [7, 2])
        self.start()
        if self.state()["tool_change"]:
            self.svc.command("cycle_start", {"resume": True})
        self.until(lambda s: s["tool_change"] and s["tool_change_number"] == 2)
        self.svc.command("cycle_start", {"resume": True})
        self.until(lambda s: s["ngc_line"] >= 11)
        self.svc.command("motion_stop")
        self.svc.command("reset")
        self.assertEqual(self.state()["lengths"]["again"], {"tool": 2, "line": 9})
        self.assertEqual(self.state()["lengths"]["stops"], [{"tool": 2, "line": 9}])          # the tools it can be begun with
        self.assertTrue(self.svc.setup_action({"action": "tool_from", "line": 9})["ok"])
        self.assertEqual((self.state()["lengths"]["from"], self.state()["lengths"]["known"]), ({"tool": 2, "line": 9}, [7]))     # T2 may be a new cutter

    def test_what_is_refused(self):
        act = lambda **r: self.svc.setup_action(r)["ok"]  # noqa: E731
        self.assertFalse(act(action="tool_stop"))
        self.assertFalse(act(action="tool_from", line=5))
        for bad in ({"tool": "x"}, {"tool": 0}, {"tool": 2, "at": "nan"}, {"tool": 998}):
            self.assertFalse(act(action="tool_measure", **bad), bad)
        self.assertTrue(self.be.load_program_text(self.NGC.replace("G0 X1 Y1", "#1 = 1\nG0 X#1 Y1"), name="VARS.ngc")[0])
        self.assertTrue(self.state()["lengths"]["whole"])
        self.assertEqual(self.state()["lengths"]["stops"], [])

    def test_the_length_and_the_work_offset_are_the_programs_own(self):
        """T1 runs with H4 in G55: both are set there, and count there only."""
        self.assertTrue(self.be.load_program_text(self.NGC.replace("G43 H7", "G43 H4").replace("G20", "G20\nG55", 1), name="OWN.ngc")[0])
        act = lambda **r: self.svc.setup_action(r)  # noqa: E731
        self.assertEqual(self.state()["lengths"]["wcs"], "G55")
        self.be._state.pos_mach = (0.0, 0.0, -3.0)
        self.assertTrue(act(action="tool_zero", tool=7)["ok"])
        s = self.state()
        self.assertEqual((s["wcs"], s["lengths"]["known"], s["lengths"]["wcs"], s["pos_work"][2]), ("G55", [7], "", 0))
        self.be.select_wcs(1)
        self.assertEqual(self.state()["lengths"]["known"], [])
        self.assertTrue(act(action="tool_measure", tool=7, at=0)["ok"])
        self.assertEqual((self.state()["lengths"]["known"], self.state()["wcs"]), ([7], "G55"))
        self.assertTrue(act(action="tool_forget", tool=7)["ok"])
        self.assertEqual(self.state()["lengths"]["known"], [])


class ProgramUnitsTests(unittest.TestCase):
    def test_units_are_those_at_the_first_move(self):
        from server import units_at_first_move as at
        self.assertEqual(at("G17 G90\nG20\n(mm)\nG21\nT7 M6\nG0 X30\nG20"), "mm")
        self.assertEqual(at("(G21)\nG20 G0 X1\nG21"), "inch")
        self.assertEqual(at("G21\no<dp_circle> call [30]\nG20"), "mm")
        self.assertIsNone(at("G0 X1"))


class BlankHintTests(unittest.TestCase):
    """The greyed hints in empty editor fields must be what the translator really does."""

    # a full, valid example of each event; the hints are checked by removing one word
    FULL = {
        "3": "N4(3)X2.Y1.5Z-.1W.1O.1R0C1D1G0K0L0F12.$",
        "4": "N4(4)X2.Y2.R.5Z-.1W.1O.1C1D1G0K0L0F12.$",
        "5": "N4(5)X2.Y2.R1.A0H6G1Z-.2W.1F10.$",
        "6": "N4(0)X3.Y1.$\nN5(6)F4T2X0Y0Z0$",
        "R": "N4(R)C0X0Y0$",
    }

    @staticmethod
    def _translate(event_line):
        from dp_to_gcode import translate
        prog = "(HINTS)\nN1(9)M6T5$\nN2(9)M3S3000$\nN3(0)X1.Y1.Z.5F10.$\n" + event_line + "\nN9(9)M30$\nEND\n"
        return translate(prog)

    @staticmethod
    def _without(line, letter):
        import re
        head, words = line.split(")", 1)
        return head + ")" + re.sub(rf"{letter}-?[\d.]+", "", words, count=1)

    def test_numeric_hints_match_the_translator(self):
        import re
        checked = 0
        for ev, line in self.FULL.items():
            last = line.splitlines()[-1]
            for letter, (hint, _) in server.BLANK_HINTS.get(ev, {}).items():
                if not re.fullmatch(r"-?[\d.]+", hint) or not re.search(rf"\){'.*'}{letter}-?[\d.]", last):
                    continue
                explicit = re.sub(rf"(\)[^$]*?){letter}-?[\d.]+", rf"\g<1>{letter}{hint}", last, count=1)
                blank = self._without(last, letter)
                pre = line.splitlines()[:-1]
                a = self._translate("\n".join(pre + [explicit]))
                b = self._translate("\n".join(pre + [blank]))
                self.assertTrue(a.ok, (ev, letter, explicit, a.errors))
                self.assertTrue(b.ok, (ev, letter, blank, b.errors))
                strip = lambda g: [l for l in g.splitlines() if not l.startswith("(DP N4") and not l.startswith("(DP N5")]  # noqa: E731
                self.assertEqual(strip(a.gcode), strip(b.gcode), f"event {ev} {letter}: blank is not {hint}")
                checked += 1
        self.assertGreaterEqual(checked, 12)

    def test_o_defaults_to_w(self):
        a = self._translate("N4(4)X2.Y2.R.5Z-.1W.1O.1C0F12.$")
        b = self._translate("N4(4)X2.Y2.R.5Z-.1W.1C0F12.$")
        strip = lambda g: [l for l in g.splitlines() if not l.startswith("(DP N4")]  # noqa: E731
        self.assertEqual(strip(a.gcode), strip(b.gcode))

    def test_required_words_are_required(self):
        for ev in ("3", "4"):
            spec = next(e for e in server.EVENT_SPECS if e["id"] == ev)
            for letter in spec["required"]:
                r = self._translate(self._without(self.FULL[ev], letter))
                # the translator refuses, or (frame R) warns that the real control stops there
                self.assertTrue(not r.ok or any("fault 036" in str(w) for w in r.warnings),
                                f"event {ev} without {letter} still translates")
                self.assertNotIn(letter, server.BLANK_HINTS.get(ev, {}), f"{ev} {letter} is required but has a hint")


class HttpLockTests(unittest.TestCase):
    """A GET reply is built under the console lock but serialised and sent after it is released,
    so a client that reads slowly cannot hold up the tick, the jog watchdog or a stop key."""

    def test_get_replies_are_sent_with_the_lock_released(self):
        from unittest import mock
        app = server.WebConsole(make_backend(demo=True))          # tick thread not started
        self.addCleanup(app.stop)
        sentinel = {"sentinel": 1}
        built_under_lock = []

        def lock_is_free() -> bool:
            got = []

            def try_it():
                ok = app._lock.acquire(blocking=False)
                if ok:
                    app._lock.release()
                got.append(ok)
            t = threading.Thread(target=try_it)
            t.start()
            t.join()
            return got[0]

        def build(*_a):
            built_under_lock.append(not lock_is_free())
            return sentinel
        for name in ("catalog_list", "catalog_preview", "editor_dict", "program_dict", "tools_dict",
                     "mdi_dict", "jog_dict", "setup_dict", "status_dict"):
            setattr(app, name, build)
        free_when_sent = []
        real_dumps = json.dumps

        def probe(obj, *a, **kw):
            if obj is sentinel:
                free_when_sent.append(lock_is_free())
            return real_dumps(obj, *a, **kw)

        srv = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(app))
        srv.daemon_threads = True
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{srv.server_address[1]}"
        paths = ("/api/catalog", "/api/catalog/preview?name=x", "/api/editor", "/api/program", "/api/tools",
                 "/api/mdi", "/api/jog", "/api/setup", "/api/status")
        try:
            with mock.patch.object(server.json, "dumps", probe):
                for p in paths:
                    self.assertEqual(json.loads(urllib.request.urlopen(base + p, timeout=5).read()), sentinel, p)
        finally:
            srv.shutdown()
            srv.server_close()
        self.assertEqual(built_under_lock, [True] * len(paths))
        self.assertEqual(free_when_sent, [True] * len(paths))


class OtherPagesTests(unittest.TestCase):
    """What is kept out here are other web pages, open in a browser that can reach the service. Who the person is: test_login.py."""

    def test_what_is_answered(self):
        ok = {"Host": "127.0.0.1:8090", "Content-Type": "application/json"}
        def why(method="POST", **more):
            return (server.refused(method, {**ok, **{k.replace("_", "-"): v for k, v in more.items()}}) or (200,))[0]
        self.assertEqual(why(), 200)
        self.assertEqual(why(Origin="http://127.0.0.1:8090"), 200)
        self.assertEqual(why(Content_Type="application/json; charset=utf-8"), 200)
        for host in ("localhost:8090", "192.0.2.7:8090", "[::1]:8090", "shop-pc:8090", "shop-pc.local"):  # privacy: ok
            self.assertEqual((why(Host=host), why("GET", Host=host)), (200, 200), host)
        # another page: its own origin, or one that hides it; and a form, which a browser sends anywhere without asking
        for origin in ("https://evil.example", "http://127.0.0.1:9999", "null"):
            self.assertEqual((why(Origin=origin), why("GET", Origin=origin)), (403, 403), origin)
        for ctype in ("text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", ""):
            self.assertEqual(why(Content_Type=ctype), 415, ctype)
        # a name of somebody else's that was made to point at this computer
        self.assertEqual((why(Host="evil.example:8090", Origin="http://evil.example:8090"), why("GET", Host="evil.example:8090")), (403, 403))
        with unittest.mock.patch.dict(os.environ, {"DP_WEB_HOSTS": "mill.example, other.example"}):
            self.assertEqual(why(Host="mill.example:8090"), 200)

    def test_a_foreign_request_does_nothing(self):
        app = server.WebConsole(make_backend(demo=True))
        srv = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(app))
        srv.daemon_threads = True
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.server_close)
        self.addCleanup(srv.shutdown)
        base = f"http://127.0.0.1:{srv.server_address[1]}"
        body = json.dumps({"action": "have", "tools": [1], "have": False}).encode()
        with tempfile.TemporaryDirectory() as tmp, unittest.mock.patch.object(server, "TOOLS_OUT_FILE", Path(tmp) / "out.json"):
            for headers in ({"Content-Type": "text/plain"}, {"Content-Type": "application/json", "Origin": "https://evil.example"}, {"Content-Type": "application/json", "Host": "evil.example"}):
                with self.assertRaises(urllib.error.HTTPError) as err:
                    urllib.request.urlopen(urllib.request.Request(base + "/api/tools", data=body, headers=headers), timeout=5)
                self.assertIn(err.exception.code, (403, 415), headers)
                self.assertFalse((Path(tmp) / "out.json").exists(), headers)
            r = json.loads(urllib.request.urlopen(urllib.request.Request(base + "/api/tools", data=body, headers={"Content-Type": "application/json", "Origin": base}), timeout=5).read())
            self.assertEqual(r["tools"]["out"], [1])


class HttpTests(unittest.TestCase):
    def test_http_endpoints(self):
        app = server.WebConsole(make_backend(demo=True))
        app.start()
        srv = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(app))
        srv.daemon_threads = True
        th = threading.Thread(target=srv.serve_forever, daemon=True)
        th.start()
        base = f"http://127.0.0.1:{srv.server_address[1]}"
        try:
            r = urllib.request.urlopen(base + "/", timeout=5)
            page, policy = r.read().decode(), r.headers["Content-Security-Policy"]
            self.assertIn("page.js", page)                       # the new page; the older one is still there
            # nothing that came in with somebody's program runs as a script there, and no page needs one of its own in its text
            scripts = policy.split("script-src ")[1].split(";")[0]
            self.assertTrue(scripts.startswith("'self' ") and "'unsafe-inline'" not in scripts and re.search(r"'sha256-[\w+/]{43}='", scripts), policy)
            # where a part's Python gets its files from is let in, and nothing else
            hosts = set(re.findall(r"https://[\w.-]+", (folders.REPO / "page/part-engine/part_files.js").read_text(encoding="utf-8")))
            self.assertEqual(set(re.findall(r"https://[\w.-]+", policy)), hosts)
            for f in (folders.PAGE_FILES).glob("*.html"):
                self.assertNotRegex(f.read_text(encoding="utf-8"), r"<script(?![^>]*\bsrc=)|\son\w+=[\"']", f.name)
            self.assertNotIn("current.html", page)
            self.assertIn("CYCLE START", urllib.request.urlopen(base + "/current.html", timeout=5).read().decode())
            self.assertIn("createViewer", urllib.request.urlopen(f"{base}/{server.folders.address_of('viewer.js')}", timeout=5).read().decode())
            prog = json.loads(urllib.request.urlopen(base + "/api/program", timeout=5).read())
            self.assertIn("result", prog)
            tools_res = json.loads(urllib.request.urlopen(base + "/api/tools", timeout=5).read())
            self.assertGreater(len(tools_res["tools"]), 0)
            t_req = urllib.request.Request(
                base + "/api/tools",
                data=json.dumps({"action": "update", "orig_tool": 3, "tool": 3, "pocket": 3, "diameter": 0.375, "z_offset": -1.25, "comment": "3/8 endmill"}).encode(),
                headers={"Content-Type": "application/json"},
            )
            t_upd = json.loads(urllib.request.urlopen(t_req, timeout=5).read())
            self.assertTrue(t_upd["ok"])
            self.assertEqual(next(t for t in t_upd["tools"]["tools"] if t["tool"] == 3)["diameter"], 0.375)
            mdi_res = json.loads(urllib.request.urlopen(base + "/api/mdi", timeout=5).read())
            self.assertIn("modals", mdi_res)
            m_req = urllib.request.Request(
                base + "/api/mdi",
                data=json.dumps({"action": "preview", "cmd": "0 X1 Y2"}).encode(),
                headers={"Content-Type": "application/json"},
            )
            m_pv = json.loads(urllib.request.urlopen(m_req, timeout=5).read())
            self.assertTrue(m_pv["ok"])
            self.assertEqual(m_pv["kind"], "dp")
            su_res = json.loads(urllib.request.urlopen(base + "/api/setup", timeout=5).read())
            self.assertEqual(len(su_res["wcs_table"]), 9)
            s_req = urllib.request.Request(
                base + "/api/setup",
                data=json.dumps({"action": "prog_inhibit", "inhibit": True}).encode(),
                headers={"Content-Type": "application/json"},
            )
            s_upd = json.loads(urllib.request.urlopen(s_req, timeout=5).read())
            self.assertTrue(s_upd["ok"])
            self.assertEqual(s_upd["setup"]["prog_inhibit"], "PI1")
            st_res = json.loads(urllib.request.urlopen(base + "/api/status", timeout=5).read())
            self.assertEqual(len(st_res["limits"]), 3)
            jog_res = json.loads(urllib.request.urlopen(base + "/api/jog", timeout=5).read())
            self.assertIn("can_jog", jog_res)
            j_req = urllib.request.Request(
                base + "/api/jog",
                data=json.dumps({"action": "step", "axis": "X", "dir": 1, "inc": 0.1, "rate": 0.5}).encode(),
                headers={"Content-Type": "application/json"},
            )
            j_upd = json.loads(urllib.request.urlopen(j_req, timeout=5).read())
            self.assertTrue(j_upd["ok"])
            self.assertAlmostEqual(j_upd["jog"]["pos_work"][0], 0.1, places=3)
            e_req = urllib.request.Request(
                base + "/api/edit",
                data=json.dumps({"action": "preview", "seq": "5", "event_id": "3", "fields": {"X": "2", "Y": "1.5", "Z": "-0.1", "W": "0.1", "R": "0.25", "F": "12"}}).encode(),
                headers={"Content-Type": "application/json"},
            )
            e_pv = json.loads(urllib.request.urlopen(e_req, timeout=5).read())
            self.assertTrue(e_pv["ok"])
            self.assertIn("block_ctx", e_pv)
            ai_res = json.loads(urllib.request.urlopen(base + "/api/ai", timeout=5).read())
            self.assertIn("available", ai_res)
            req = urllib.request.Request(base + "/api/cmd", data=json.dumps({"cmd": "feed", "value": 90}).encode(),
                                         headers={"Content-Type": "application/json"})
            self.assertTrue(json.loads(urllib.request.urlopen(req, timeout=5).read())["ok"])
            with urllib.request.urlopen(base + "/api/events", timeout=5) as ev:
                line = b""
                while not line.startswith(b"data:"):
                    line = ev.readline()
            self.assertIn("banner", json.loads(line[5:]))
            # files outside static/ are not served
            import http.client
            conn = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=5)
            conn.request("GET", "/../server.py")
            self.assertEqual(conn.getresponse().status, 404)
            conn.close()
        finally:
            srv.shutdown()
            app.stop()


class ToolsTests(unittest.TestCase):
    def setUp(self):
        import shutil
        import tempfile
        self.tmp = tempfile.TemporaryDirectory()
        self.tbl = Path(self.tmp.name) / "tool.tbl"
        self.tbl.write_text(
            "; header comment kept\n"
            "\n"
            "T1 P1 X0.1 Y-0.2 D0.125 Z0 Q2 ;stub drill\n"
            "T3 P3 D0.25 Z-0.5 ;quarter endmill\n"
            "; middle comment kept\n"
            "T5 P5 D0.375 Z0 ;three-eighths\n",
            encoding="utf-8",
        )
        progs = folders.ALL_PROGRAMS
        shutil.copy(folders.REPO / "tests/programs/one-thing/frame_mill.dp", Path(self.tmp.name) / "frame_mill.dp")
        be = make_backend(demo=True, program_dir=self.tmp.name)
        be._explicit_tool_table_path = self.tbl
        self.app = server.WebConsole(be)

    def tearDown(self):
        self.app.stop()
        self.tmp.cleanup()

    def test_writer_preserves_comments_order_extra_columns_and_symlinks(self):
        import tool_table_io
        real = Path(self.tmp.name) / "real.tbl"
        link = Path(self.tmp.name) / "link.tbl"
        real.write_text(self.tbl.read_text(encoding="utf-8"), encoding="utf-8")
        link.symlink_to(real)

        ok, msg = tool_table_io.update_tool(
            link, orig_tool=1, tool=1, pocket=11, diameter=0.1875, z_offset=-1.25, comment="updated drill"
        )
        self.assertTrue(ok, msg)
        self.assertTrue(link.is_symlink())
        lines = real.read_text(encoding="utf-8").splitlines()
        self.assertEqual(lines[0], "; header comment kept")
        self.assertEqual(lines[1], "")
        self.assertEqual(lines[2], "T1 P11 X0.1 Y-0.2 D0.1875 Z-1.25 Q2 ;updated drill")
        self.assertEqual(lines[4], "; middle comment kept")
        leftover_tmps = [p for p in Path(self.tmp.name).iterdir() if p.name.endswith(".tmp")]
        self.assertEqual(leftover_tmps, [])

        ok, msg = tool_table_io.add_tool(link, tool=7, pocket=7, diameter=0.5, z_offset=-2.0, comment="half inch")
        self.assertTrue(ok, msg)
        ok, msg = tool_table_io.delete_tool(link, tool=5)
        self.assertTrue(ok, msg)
        lines2 = real.read_text(encoding="utf-8").splitlines()
        self.assertIn("; middle comment kept", lines2)
        self.assertFalse(any(ln.startswith("T5 ") for ln in lines2))
        self.assertEqual(lines2[-1], "T7 P7 D0.5 Z-2 ;half inch")

    def test_validation_rejects_bad_inputs(self):
        import tool_table_io
        for bad in (
            {"tool": 0, "pocket": 1, "diameter": 0.25, "z_offset": 0},
            {"tool": 1000, "pocket": 1, "diameter": 0.25, "z_offset": 0},
            {"tool": 1.5, "pocket": 1, "diameter": 0.25, "z_offset": 0},
            {"tool": "abc", "pocket": 1, "diameter": 0.25, "z_offset": 0},
            {"tool": 2, "pocket": -1, "diameter": 0.25, "z_offset": 0},
            {"tool": 2, "pocket": 1.5, "diameter": 0.25, "z_offset": 0},
            {"tool": 2, "pocket": 2, "diameter": -0.1, "z_offset": 0},
            {"tool": 2, "pocket": 2, "diameter": "xyz", "z_offset": 0},
            {"tool": 2, "pocket": 2, "diameter": 0.25, "z_offset": "nan"},
        ):
            ok, err, _ = tool_table_io.validate_tool_fields(bad)
            self.assertFalse(ok, (bad, err))

        self.assertFalse(self.app.tools_action({"action": "add", "tool": 3, "pocket": 3, "diameter": 0.5, "z_offset": 0})["ok"])
        self.assertFalse(self.app.tools_action({"action": "update", "orig_tool": 1, "tool": 3, "pocket": 1, "diameter": 0.5, "z_offset": 0})["ok"])
        self.assertFalse(self.app.tools_action({"action": "delete", "tool": 99})["ok"])

    def test_update_reaches_program_preview_and_catalog_cache(self):
        # frame_mill.dp uses T3; initial preview diameter is 0.25
        pv1 = self.app.catalog_preview("frame_mill.dp")
        self.assertEqual(pv1["tool_table"][3], 0.25)
        self.assertEqual(self.app.program_dict()["tool_table"][3], 0.25)

        t_info = self.app.tools_dict()
        self.assertEqual(t_info["program_tools"], [3])
        self.assertEqual(t_info["missing_tools"], [])
        self.assertEqual(t_info["zero_dia_tools"], [])

        v0 = self.app.state_dict(self.app.backend.poll())["tools_version"]
        res = self.app.tools_action({
            "action": "update", "orig_tool": 3, "tool": 3, "pocket": 3,
            "diameter": 0.625, "z_offset": -1.5, "comment": "bigger cutter",
        })
        self.assertTrue(res["ok"], res["message"])
        v1 = self.app.state_dict(self.app.backend.poll())["tools_version"]
        self.assertNotEqual(v0, v1)
        self.assertEqual(self.app.program_dict()["tool_table"][3], 0.625)
        pv2 = self.app.catalog_preview("frame_mill.dp")
        self.assertEqual(pv2["tool_table"][3], 0.625)

        # Missing & zero-diameter flagging
        self.app.tools_action({"action": "update", "orig_tool": 3, "tool": 3, "pocket": 3, "diameter": 0, "z_offset": 0})
        self.assertEqual(self.app.tools_dict()["zero_dia_tools"], [3])
        self.app.tools_action({"action": "delete", "tool": 3})
        self.assertEqual(self.app.tools_dict()["missing_tools"], [3])

    def test_bring_tools(self):
        """A shop's own list: it takes the places of the same numbers, all or nothing, and keeps a copy of the table as it was."""
        from unittest import mock
        tbl = self.app.backend.tool_table_path
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(server, "TOOLS_OUT_FILE", Path(tmp) / "out.json"):
            self.app.tools_action({"action": "add", "tool": 41, "diameter": 0.5, "z_offset": -2, "comment": "1/2 end mill"})
            self.app.tools_action({"action": "add", "tool": 42, "diameter": 0.5, "z_offset": -3, "comment": "1/2 end mill"})
            before = tbl.read_text(encoding="utf-8")
            old = {t["tool"] for t in self.app.tools_dict()["tools"]}
            bring = lambda some, only=False: self.app.tools_action({"action": "bring", "tools": some, "only": only})
            for bad in (None, [], [{"tool": 1}], [{"tool": 41, "diameter": 0.5}, {"tool": 41, "diameter": 0.4}], [{"tool": 41, "diameter": 0.7, "comment": "x"}, {"tool": 1000, "diameter": 0.4}], ["x"]):
                self.assertFalse(bring(bad)["ok"], bad)
            self.assertEqual(tbl.read_text(encoding="utf-8"), before)
            r = bring([{"tool": 41, "diameter": 0.5, "comment": "1/2 end mill, 3 flute, carbide", "z_offset": 9}, {"tool": 42, "diameter": 0.5, "comment": "1/2 drill\nT43 P43 D1"}, {"tool": 77, "diameter": 0.25, "comment": "1/4 reamer"}], True)
            self.assertTrue(r["ok"], r["message"])
            got = {t["tool"]: t for t in r["tools"]["tools"]}
            self.assertEqual(set(got), old | {77})
            # a length stays with the same tool, never with another one
            self.assertEqual([got[n]["z_offset"] for n in (41, 42, 77)], [-2, 0, 0])
            self.assertEqual(got[41]["comment"], "1/2 end mill, 3 flute, carbide")
            self.assertEqual(set(r["tools"]["out"]), old - {41, 42})
            kept = [p for p in tbl.parent.iterdir() if p.name.startswith(f"{tbl.name}.before-")]
            self.assertEqual([p.read_text(encoding="utf-8") for p in kept], [before])
            # nor does a length that was measured in this session
            k = self.app._tool_lengths(self.app.backend.poll())
            k.holders = True
            for t in (41, 42, 77):
                k.measured(t, 0.0, (1, 0.0))
            bring([{"tool": 41, "diameter": 0.5, "comment": "1/2 end mill, 4 flute"}, {"tool": 42, "diameter": 0.5, "comment": "1/2 end mill"}])
            self.assertEqual(sorted(k.tools), [41, 77])
            self.app.tools_action({"action": "update", "orig_tool": 41, "tool": 41, "pocket": 41, "diameter": 0.375, "z_offset": 0, "comment": "3/8 end mill"})
            self.app.tools_action({"action": "delete", "tool": 77})
            self.assertEqual(sorted(k.tools), [])
            self.app.tools_action({"action": "update", "orig_tool": 41, "tool": 41, "pocket": 41, "diameter": 0.5, "z_offset": 0, "comment": "1/2 end mill"})
            # and one that is brought in later is in the shop, whatever was unticked
            some = sorted(old - {41, 42})[:1]
            r = bring([{"tool": some[0], "diameter": 0.25, "comment": "1/4 end mill"}])
            self.assertEqual(set(r["tools"]["out"]), old - {41, 42} - set(some))

    def test_reload_defers_until_idle(self):
        be = self.app.backend
        reloads = []
        orig_reload = be.reload_tool_table
        be.reload_tool_table = lambda: (reloads.append(1), orig_reload())[1]
        be._step = lambda: None
        with be._lock:
            be._state.interp_state = "READING"

        r = self.app.tools_action({"action": "add", "tool": 9, "pocket": 9, "diameter": 0.5, "z_offset": 0, "comment": "busy"})
        self.assertTrue(r["ok"])
        self.assertTrue(r["tools"]["pending_reload"])
        self.assertEqual(reloads, [])

        with be._lock:
            be._state.interp_state = "IDLE"
        self.app._core_tick(be.poll())
        self.assertFalse(self.app.tools_dict()["pending_reload"])
        self.assertEqual(len(reloads), 1)

    def test_load_safety_gates(self):
        be = self.app.backend
        with be._lock:
            be._state.estop = True
            be._state.machine_on = False
            be._state.homed = (False, False, False)
            be._state.all_homed = False

        # Refused when E-STOP, OFF, unhomed, busy, or missing
        r = self.app.tools_action({"action": "load", "tool": 3})
        self.assertFalse(r["ok"])
        self.assertIn("E-STOP", r["message"])

        be.set_estop(False)
        r = self.app.tools_action({"action": "load", "tool": 3})
        self.assertFalse(r["ok"])
        self.assertIn("POWER", r["message"])

        be.machine_on(True)
        r = self.app.tools_action({"action": "load", "tool": 3})
        self.assertFalse(r["ok"])
        self.assertIn("HOME", r["message"])

        be.home_all()
        be._step = lambda: None
        with be._lock:
            be._state.interp_state = "READING"
        r = self.app.tools_action({"action": "load", "tool": 3})
        self.assertFalse(r["ok"])
        self.assertIn("RESET", r["message"])

        with be._lock:
            be._state.interp_state = "IDLE"
        r = self.app.tools_action({"action": "load", "tool": 88})
        self.assertFalse(r["ok"])
        self.assertIn("not in the tool table", r["message"])

        r = self.app.tools_action({"action": "load", "tool": 3})
        self.assertTrue(r["ok"], r["message"])
        self.assertEqual(be.poll().tool_in_spindle, 3)

    def test_tools_this_shop_has_not_got(self):
        """They stay in the table, are known by the page, and the choice is kept beside others' tables."""
        from unittest import mock
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(server, "TOOLS_OUT_FILE", Path(tmp) / "x" / "out.json"):
            before = self.app.tools_dict()
            self.assertEqual(before["out"], [])
            some = [t["tool"] for t in before["tools"]][:2]
            r = self.app.tools_action({"action": "have", "tools": [*some, 9999], "have": False})
            self.assertTrue(r["ok"])
            self.assertEqual(r["tools"]["out"], some)
            self.assertEqual(len(r["tools"]["tools"]), len(before["tools"]))
            self.assertNotEqual(r["tools"]["version"], before["version"])
            self.assertEqual(self.app.tools_action({"action": "have", "tools": some[:1], "have": True})["tools"]["out"], some[1:])
            self.assertFalse(self.app.tools_action({"action": "have", "tools": ["x"], "have": False})["ok"])
            self.assertEqual(self.app.tools_dict()["out"], some[1:])

    def test_how_long_a_tool_change_takes(self):
        from unittest import mock
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(server, "TOOLS_OUT_FILE", Path(tmp) / "out.json"):
            self.assertEqual(self.app.tools_dict()["machine"]["change"], 2.0)            # by hand, unless somebody says so
            r = self.app.tools_action({"action": "change", "minutes": 0.15})
            self.assertEqual((r["ok"], r["tools"]["machine"]["change"], self.app.part_dict()["machine"]["change"]), (True, 0.15, 0.15))
            for bad in (None, "x", -1, 31, float("nan")):
                self.assertFalse(self.app.tools_action({"action": "change", "minutes": bad})["ok"], bad)
            self.assertNotIn("force", self.app.tools_dict()["machine"])
            self.assertEqual(self.app.tools_action({"action": "force", "force": 0.6})["tools"]["machine"]["force"], 0.6)
            for bad in (0, "x", None, True, 9):
                self.assertFalse(self.app.tools_action({"action": "force", "force": bad})["ok"], bad)
            self.assertNotIn("force", self.app.tools_action({"action": "force", "force": 1})["tools"]["machine"])
            self.assertEqual([self.app.tools_action({"action": "coolant", "of": q})["tools"]["machine"].get("coolant") for q in ("mist", "none", "flood")], ["mist", "none", None])
            self.assertFalse(self.app.tools_action({"action": "coolant", "of": "M8"})["ok"])
            # the vise: all of it or nothing, and what is wrong in words
            vise = {"stop": "right", "fixed": "back", "open": 6, "wide": 6, "high": 1.75, "parallels": [1.5, 1.25, 1.5]}
            self.assertEqual(self.app.tools_action({"action": "vise", "vise": vise})["tools"]["machine"]["vise"], {**vise, "parallels": [1.25, 1.5]})
            for wrong in ({"stop": "up"}, {"fixed": None}, {"open": "6"}, {"high": 0}, {"wide": True}, {"parallels": [2]}, {"parallels": ["a"]}, {"open": float("nan")}, {"slots": 99}, {"slots": None}):
                got = self.app.tools_action({"action": "vise", "vise": {**vise, **wrong}})
                self.assertFalse(got["ok"], wrong)
                self.assertTrue(got["message"])
            self.assertEqual(self.app.tools_dict()["machine"]["vise"]["stop"], "right")
            # what the tools sit in, and the spindle's nose: kept beside the tool table, never in it
            self.assertNotIn("holders", self.app.tools_dict()["machine"])
            holder = lambda **q: self.app.tools_action({"action": "holder", **q})  # noqa: E731
            held = lambda r: r["tools"]["machine"].get("holders")  # noqa: E731
            self.assertEqual(held(holder(tool=7, d=0.5, **{"is": "large"})), {"tools": {"7": {"d": 0.5, "is": "large"}}})
            self.assertEqual(held(holder(tool=8, d=0.25, **{"is": [[1.34, 1.75, 2]]}))["tools"]["8"], {"d": 0.25, "is": [[1.34, 1.75, 2.0]]})
            self.assertEqual(held(holder(nose={"d": 4, "long": 3}))["nose"], {"d": 4.0, "long": 3.0})
            for wrong in ({"tool": 7, "d": 0.5, "is": "magic"}, {"tool": 7, "d": 0.5, "is": [[1, 1]]}, {"tool": 7, "d": 0.5, "is": [[1, 1, float("nan")]]}, {"tool": "7", "d": 0.5, "is": "large"}, {"tool": 7, "is": "large"}, {"nose": {"d": 99, "long": 1}}):
                got = holder(**wrong)
                self.assertFalse(got["ok"], wrong)
                self.assertTrue(got["message"])
            self.assertEqual(held(holder(tool=8, d=0.25, **{"is": None})), {"nose": {"d": 4.0, "long": 3.0}, "tools": {"7": {"d": 0.5, "is": "large"}}})
            self.assertEqual(held(holder(all={"tools": {"3": {"d": 0.25, "is": "small"}, "x": 1}})), {"tools": {"3": {"d": 0.25, "is": "small"}}})
            self.assertIsNone(held(holder(tool=3, d=0.25, **{"is": None})))
            self.assertIs(self.app.tools_action({"action": "taps", "on": True})["tools"]["machine"]["taps"], True)
            self.assertFalse(self.app.tools_action({"action": "taps", "on": "yes"})["ok"])
            self.assertIs(self.app.tools_action({"action": "taps", "on": False})["tools"]["machine"]["taps"], False)
            self.assertEqual(self.app.tools_action({"action": "kind", "kind": "dp"})["tools"]["machine"]["kind"], "dp")
            self.assertFalse(self.app.tools_action({"action": "kind", "kind": "gcode"})["ok"])
            self.assertNotIn("kind", self.app.tools_action({"action": "kind", "kind": "ngc"})["tools"]["machine"])
            self.assertIs(self.app.tools_action({"action": "against", "on": True})["tools"]["machine"]["against"], True)
            self.assertFalse(self.app.tools_action({"action": "against", "on": 1})["ok"])
            self.assertNotIn("against", self.app.tools_action({"action": "against", "on": False})["tools"]["machine"])
            self.assertEqual(self.app.tools_dict()["machine"]["change"], 0.15)
            # and a speed for good
            put = lambda **q: self.app.tools_action({"action": "mine", "tool": 7, "material": "aluminum", "group": "clear", "dia": 0.5, **q})  # noqa: E731
            self.assertEqual(put(rpm=0, feed=1.25)["tools"]["machine"]["mine"], {"7 aluminum clear": [0, 1.25, 0.5]})
            self.assertEqual(self.app.tools_dict()["machine"]["change"], 0.15)
            for bad in (dict(rpm=-1, feed=1), dict(rpm="x", feed=1), dict(rpm=3000, feed=1), dict(rpm=1, feed=1, dia=0), dict(rpm=1, feed=1, dia=None), dict(rpm=1, feed=1, material="A b"), dict(rpm=1, feed=1, tool="../7")):
                self.assertFalse(put(**bad)["ok"], bad)
            self.assertNotIn("mine", put(rpm=0, feed=0)["tools"]["machine"])
            r = self.app.tools_action({"action": "mine", "all": {"3 steel finish": [0.9, 0, 0.25], "4 steel finish": [900, 0], "x": [1, 1, 1]}})
            self.assertEqual(r["tools"]["machine"]["mine"], {"3 steel finish": [0.9, 0, 0.25]})

    def test_what_silent_end_mills_are_made_of(self):
        from unittest import mock
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(server, "TOOLS_OUT_FILE", Path(tmp) / "out.json"):
            self.assertEqual(self.app.tools_dict()["mills"], "")
            some = self.app.tools_dict()["tools"][0]["tool"]
            self.app.tools_action({"action": "have", "tools": [some], "have": False})
            self.assertEqual(self.app.tools_action({"action": "mills", "of": "carbide"})["tools"]["mills"], "carbide")
            self.assertEqual(self.app.tools_dict()["out"], [some])           # the one does not forget the other
            self.app.tools_action({"action": "have", "tools": [some], "have": True})
            self.assertEqual(self.app.backend.mills_are(), "carbide")
            self.assertFalse(self.app.tools_action({"action": "mills", "of": "cheese"})["ok"])
            self.assertEqual(self.app.tools_action({"action": "mills", "of": "hss"})["tools"]["mills"], "")

    def test_the_spindle_by_the_machines_file_and_by_what_the_shop_says(self):
        with tempfile.TemporaryDirectory() as tmp, unittest.mock.patch.object(server, "TOOLS_OUT_FILE", Path(tmp) / "out.json"):
            ini = Path(tmp) / "m.ini"
            self.app.backend.ini_path = ini
            ini.write_text("[TRAJ]\nMOTOR_HP = 99\n[SPINDLE_0]\nMAX_FORWARD_VELOCITY = 6000\n")
            self.assertIsNone(self.app.spindle())
            ini.write_text("[SPINDLE_0]\n# the plate\nMOTOR_HP = 5\nMOTOR_HP_RPM = 3750\nLOW_GEAR_RPM = 420\n[EMCIO]\nLOW_GEAR_RPM = 1\n")
            self.assertEqual(self.app.spindle(), {"hp": 5, "full": 3750, "low": 420, "assumed": True})          # (a pretended machine's: on a mill its file is taken at its word)
            poll = self.app.backend.poll
            with unittest.mock.patch.object(self.app.backend, "poll", lambda: dataclasses.replace(poll(), backend_name="linuxcnc")):
                self.assertEqual(self.app.spindle(), {"hp": 5, "full": 3750, "low": 420})
            self.assertEqual(self.app.part_dict()["spindle"]["hp"], 5)
            self.assertEqual(self.app.tools_action({"action": "spindle", "hp": 10, "full": 6000, "low": 0})["tools"]["spindle"], {"hp": 10, "full": 6000, "low": 0})
            for bad in ({"hp": 5}, {"hp": 5, "full": 400, "low": 420}, {"hp": "x", "full": 400}):
                self.assertFalse(self.app.tools_action({"action": "spindle", **bad})["ok"], bad)
            self.assertEqual(self.app.backend.spindle_is()["hp"], 10)
            self.assertEqual(self.app.tools_action({"action": "spindle"})["tools"]["spindle"]["hp"], 5)
            # the fastest it turns, when that was said: programs are planned with it, and it wins over the INI's
            fast = self.app.tools_action({"action": "spindle", "hp": 2, "full": 1700, "low": 0, "top": 2000})["tools"]
            self.assertEqual((fast["max_rpm"], fast["spindle"]["top"], self.app.part_dict()["max_rpm"]), (2000, 2000, 2000))
            self.assertFalse(self.app.tools_action({"action": "spindle", "hp": 2, "full": 1700, "top": -5})["ok"])
            self.app.tools_action({"action": "spindle"})

    def test_demo_never_modifies_tracked_tool_tbl(self):
        tracked = folders.REPO / "linuxcnc/practice-machine/tool.tbl"
        before = tracked.read_bytes()
        app = server.WebConsole(make_backend(demo=True))
        try:
            self.assertNotEqual(app.backend.tool_table_path.resolve(), folders.REPO / "linuxcnc/practice-machine/tool.tbl")
            r = app.tools_action({"action": "add", "tool": 77, "pocket": 77, "diameter": 0.5, "z_offset": 0, "comment": "tmp"})
            self.assertTrue(r["ok"], r["message"])
            self.assertEqual(tracked.read_bytes(), before)
        finally:
            app.stop()


class MdiTests(unittest.TestCase):
    def setUp(self):
        self.app = server.WebConsole(make_backend(demo=True))

    def tearDown(self):
        self.app.stop()

    def test_preview_and_run_gcode_and_convomill(self):
        pv = self.app.mdi_action({"action": "preview", "cmd": "0 X1.5 Y2.5"})
        self.assertTrue(pv["ok"], pv)
        self.assertEqual(pv["kind"], "dp")
        self.assertEqual(pv["normalized"], "(0) X1.5 Y2.5")
        self.assertTrue(any("X1.5" in ln for ln in pv["gcode_lines"]), pv)

        bad = self.app.mdi_action({"action": "preview", "cmd": "3 X1"})
        self.assertFalse(bad["ok"])
        self.assertIn("missing", bad["message"].lower())

        r1 = self.app.mdi_action({"action": "run", "cmd": "G0 X1.25 Y0.5"})
        self.assertTrue(r1["ok"], r1)
        self.assertAlmostEqual(self.app.backend.poll().pos_work[0], 1.25, places=3)

        r2 = self.app.mdi_action({"action": "run", "cmd": "0 Y1.75"})
        self.assertTrue(r2["ok"], r2)
        self.assertAlmostEqual(self.app.backend.poll().pos_work[1], 1.75, places=3)
        self.assertEqual(len(self.app.mdi_dict()["history"]), 2)

        clr = self.app.mdi_action({"action": "clear"})
        self.assertTrue(clr["ok"])
        self.assertEqual(clr["mdi"]["history"], [])

    def test_mdi_safety_gates(self):
        be = self.app.backend
        with be._lock:
            be._state.estop = True
            be._state.machine_on = False
            be._state.homed = (False, False, False)
            be._state.all_homed = False

        r = self.app.mdi_action({"action": "run", "cmd": "G0 X1"})
        self.assertFalse(r["ok"])
        self.assertIn("E-STOP", r["message"])

        be.set_estop(False)
        r = self.app.mdi_action({"action": "run", "cmd": "G0 X1"})
        self.assertFalse(r["ok"])
        self.assertIn("POWER", r["message"])

        be.machine_on(True)
        r = self.app.mdi_action({"action": "run", "cmd": "G0 X1"})
        self.assertFalse(r["ok"])
        self.assertIn("HOME", r["message"])

        be.home_all()
        be._step = lambda: None
        with be._lock:
            be._state.interp_state = "READING"
        r = self.app.mdi_action({"action": "run", "cmd": "G0 X1"})
        self.assertFalse(r["ok"])
        self.assertIn("RESET", r["message"])

    def test_mdi_extended_cycle_at_nonzero_pos_work(self):
        self.assertTrue(self.app.mdi_action({"action": "run", "cmd": "G0 X1.5 Y2.25 Z0.5"})["ok"])
        pv = self.app.mdi_action({"action": "preview", "cmd": "X5 Z-.25 W0.5 L2"})
        self.assertTrue(pv["ok"], pv)
        self.assertEqual(pv["block_kind"], "dp")
        self.assertEqual(pv["cycle_g"], 5)
        self.assertEqual(pv["cycle_name"], "ROUNDED SLOT")
        self.assertEqual(pv["cycle_label"], "X5 ROUNDED SLOT")
        self.assertTrue(pv["translated_ngc"], pv)
        segs = pv["result"]["segments"]
        self.assertGreater(len(segs), 0)
        # Slot centered near X1.5 Y2.25 extends beyond X=1.5
        self.assertTrue(any(abs(s["end"][0] - 1.5) > 0.25 and abs(s["end"][1] - 2.25) < 1.0 for s in segs), segs[:5])

        run = self.app.mdi_action({"action": "run", "cmd": "X5 Z-.25 W0.5 L2"})
        self.assertTrue(run["ok"], run)
        self.assertEqual(run["block_kind"], "dp")
        self.assertEqual(run["cycle_g"], 5)
        self.assertEqual(run["cycle_label"], "X5 ROUNDED SLOT")
        self.assertTrue(run["translated_ngc"])
        self.assertTrue(run["result"]["segments"])


class JogTests(unittest.TestCase):
    def setUp(self):
        self.app = server.WebConsole(make_backend(demo=True))

    def tearDown(self):
        self.app.stop()

    def test_live_run_line_and_segment_follow_the_tool(self):
        # LIVE: the line and segment come from the machine position (LinuxCNC's own line runs
        # ahead of the motion), never ahead of LinuxCNC's line, and the segment only moves on
        app = self.app
        self.assertTrue(app.jog_dict()["can_jog"], app.jog_dict()["block_reason"])
        r = app.command("cycle_start", {"prog_version": app.backend.program_version()})
        self.assertTrue(r["ok"], r)
        segs = app.backend.program_info()["segments"]
        last = -1
        seen = 0
        for _ in range(40):
            time.sleep(0.05)
            st = app.backend.poll()
            d = app.state_dict(st)
            if st.interp_state == "IDLE":
                break
            ls = d["live_seg"]
            self.assertIsNotNone(ls)
            self.assertGreaterEqual(ls["idx"], last)
            last = ls["idx"]
            self.assertLessEqual(d["ngc_line"], int(st.raw_exec_line or st.exec_line))
            seen += 1
        self.assertGreater(seen, 3)
        self.assertGreater(last, 0)
        app.command("reset")
        d = app.state_dict(app.backend.poll())
        self.assertIsNone(d["live_seg"])

    def test_cont_jog_needs_heartbeat(self):
        # A held continuous jog keeps going only while the page keeps sending cont_hold; when
        # they stop (network drop, frozen tab) the tick's watchdog stops the axis.
        app = self.app
        self.assertTrue(app.jog_dict()["can_jog"], app.jog_dict()["block_reason"])
        r = app.jog_action({"action": "cont_start", "axis": "X", "dir": 1, "rate": 0.2})
        self.assertTrue(r["ok"], r)
        self.assertEqual(r["hold_ms"], int(server.JOG_HOLD_S * 1000))
        self.assertGreater(app.backend._jog_vel[0], 0)
        t0 = time.monotonic()
        # in time: nothing stops, and a heartbeat moves the deadline on
        with app._lock:
            self.assertEqual(app._jog_watchdog(app.backend.poll(), now=t0), [])
        h = app.jog_action({"action": "cont_hold", "axis": "X"})
        self.assertEqual(h, {"ok": True, "held": True})
        with app._lock:
            self.assertEqual(app._jog_watchdog(app.backend.poll(), now=t0 + server.JOG_HOLD_S * 0.9), [])
        self.assertGreater(app.backend._jog_vel[0], 0)
        # heartbeats stop: the axis is stopped and said so in the log
        with app._lock:
            stopped = app._jog_watchdog(app.backend.poll(), now=time.monotonic() + server.JOG_HOLD_S + 0.1)
        self.assertEqual(stopped, [0])
        self.assertEqual(app.backend._jog_vel[0], 0.0)
        # a late heartbeat does not restart it; the page is told it stopped
        late = app.jog_action({"action": "cont_hold", "axis": "X"})
        self.assertFalse(late["ok"])
        self.assertIn("not running", late["message"])
        self.assertEqual(app.backend._jog_vel[0], 0.0)
        # releasing normally clears the watch
        app.jog_action({"action": "cont_start", "axis": "Y", "dir": -1, "rate": 0.2})
        app.jog_action({"action": "cont_stop", "axis": "Y"})
        self.assertEqual(app._jog_hold, {})
        # the tick loop itself runs the watchdog (real time, no injected clock)
        app.jog_action({"action": "cont_start", "axis": "Z", "dir": -1, "rate": 0.2})
        app.start()
        try:
            deadline = time.monotonic() + 3.0
            while app.backend._jog_vel[2] != 0.0 and time.monotonic() < deadline:
                time.sleep(0.05)
        finally:
            app.stop()
        self.assertEqual(app.backend._jog_vel[2], 0.0)

    def test_go_home_rapids_to_machine_zero_z_first(self):
        # GO HOME queues G53 Z0 then G53 X0 Y0 as MDI (Z lifts before X and Y travel), shows as
        # going_home until the machine is idle again, and STOP JOG (cont_stop, no axis) aborts it.
        app = self.app
        r = app.mdi_action({"action": "run", "cmd": "G0 X2 Y1.5 Z-0.5"})
        self.assertTrue(r["ok"], r)
        sent = []
        real_run = app.backend.run_mdi
        app.backend.run_mdi = lambda ln: (sent.append(ln), real_run(ln))[1]
        g = app.jog_action({"action": "go_home"})
        self.assertTrue(g["ok"], g)
        self.assertEqual(sent, ["G53 G0 Z0", "G53 G0 X0 Y0"])
        self.assertEqual([round(v, 4) for v in app.backend.poll().pos_mach], [0.0, 0.0, 0.0])
        self.assertTrue(g["jog"]["going_home"])
        # idle again: going_home clears once the grace time has passed, not before
        with app._lock:
            st = app.backend.poll()
            self.assertTrue(app._go_home_watch(st, now=app._going_home + 0.1))
            self.assertFalse(app._go_home_watch(st, now=app._going_home + server.GO_HOME_GRACE_S + 0.1))
        self.assertFalse(app.jog_dict()["going_home"])
        # already there: nothing is sent
        sent.clear()
        again = app.jog_action({"action": "go_home"})
        self.assertTrue(again["ok"])
        self.assertIn("Already", again["message"])
        self.assertEqual(sent, [])
        # STOP JOG with no axis aborts a running GO HOME (RESET's rewind)
        app.mdi_action({"action": "run", "cmd": "G0 X1"})
        app.jog_action({"action": "go_home"})
        rewound = []
        app.backend.rewind = lambda: rewound.append(1) or True
        s = app.jog_action({"action": "cont_stop"})
        self.assertEqual(s["message"], "GO HOME stopped")
        self.assertEqual(rewound, [1])
        self.assertIsNone(app._going_home)
        # refused like a jog when not ready
        self.assertTrue(app.command("estop")["ok"])
        bad = app.jog_action({"action": "go_home"})
        self.assertFalse(bad["ok"])
        self.assertIn("E-STOP", bad["message"])

    def test_jog_step_cont_zero_spindle_coolant_and_safety_gates(self):
        j = self.app.jog_dict()
        for key in (
            "units", "ini_units", "wcs", "pos_work", "pos_mach", "homed", "all_homed",
            "overtravel", "can_jog", "block_reason", "can_home", "home_reason",
            "can_spindle_on", "spindle_reason", "spindle_dir", "spindle_rpm",
            "spindle_selector", "spindle_brake", "coolant_selector",
            "coolant_flood", "coolant_mist", "steps", "rates", "limits",
        ):
            self.assertIn(key, j)
        self.assertTrue(j["can_jog"])

        # Step jog moves axis and updates pos_work
        r_step = self.app.jog_action({"action": "step", "axis": "X", "dir": 1, "inc": 0.25, "rate": 0.5})
        self.assertTrue(r_step["ok"], r_step)
        self.assertAlmostEqual(r_step["jog"]["pos_work"][0], 0.25, places=4)

        # Continuous start sets mock velocity, and cont_stop works even under E-STOP
        r_cs = self.app.jog_action({"action": "cont_start", "axis": "Y", "dir": -1, "rate": 0.2})
        self.assertTrue(r_cs["ok"], r_cs)
        self.assertLess(self.app.backend._jog_vel[1], 0)
        self.app.command("estop")
        self.assertFalse(self.app.jog_action({"action": "cont_start", "axis": "X", "dir": 1, "rate": 0.2})["ok"])
        r_stop = self.app.jog_action({"action": "cont_stop"})
        self.assertTrue(r_stop["ok"], r_stop)
        self.assertEqual(self.app.backend._jog_vel, [0.0, 0.0, 0.0])

        # Re-arm, move, and test zero_axis
        self.assertTrue(self.app.command("power")["ok"])
        y0 = self.app.jog_dict()["pos_work"][1]
        self.assertTrue(self.app.jog_action({"action": "step", "axis": "Y", "dir": 1, "inc": 0.5, "rate": 0.5})["ok"])
        r_zx = self.app.jog_action({"action": "zero_axis", "axis": "X"})
        self.assertTrue(r_zx["ok"], r_zx)
        self.assertAlmostEqual(r_zx["jog"]["pos_work"][0], 0.0, places=4)
        self.assertAlmostEqual(r_zx["jog"]["pos_work"][1], y0 + 0.5, places=4)
        r_zxy = self.app.jog_action({"action": "zero_axis", "axis": "XY"})
        self.assertTrue(r_zxy["ok"], r_zxy)
        self.assertAlmostEqual(r_zxy["jog"]["pos_work"][1], 0.0, places=4)

        # Spindle & coolant controls
        r_cw = self.app.jog_action({"action": "spindle", "dir": "CW"})
        self.assertTrue(r_cw["ok"], r_cw)
        self.assertEqual(r_cw["jog"]["spindle_dir"], "CW")
        self.assertGreater(r_cw["jog"]["spindle_rpm"], 0)
        r_brk = self.app.jog_action({"action": "spindle", "brake": "OFF"})
        self.assertTrue(r_brk["ok"], r_brk)
        self.assertEqual(r_brk["jog"]["spindle_brake"], "OFF")
        self.assertTrue(self.app.jog_action({"action": "spindle", "dir": "OFF"})["ok"])
        self.assertEqual(self.app.jog_dict()["spindle_dir"], "STOP")

        r_cool = self.app.jog_action({"action": "coolant", "mode": "MAN"})
        self.assertTrue(r_cool["ok"], r_cool)
        self.assertTrue(r_cool["jog"]["coolant_flood"])
        self.assertTrue(self.app.jog_action({"action": "coolant", "mode": "OFF"})["ok"])
        self.assertFalse(self.app.jog_dict()["coolant_flood"])

        # Motion blocked across E-STOP, Power OFF, Unhomed, Running, and Overtravel direction
        be = self.app.backend
        with be._lock:
            be._state.overtravel = "X+"
        self.assertFalse(self.app.jog_action({"action": "step", "axis": "X", "dir": 1, "inc": 0.1, "rate": 0.2})["ok"])
        self.assertTrue(self.app.jog_action({"action": "step", "axis": "X", "dir": -1, "inc": 0.1, "rate": 0.2})["ok"])
        with be._lock:
            be._state.overtravel = ""
            be._state.homed = (False, True, True)
            be._state.all_homed = False
        r_unh = self.app.jog_action({"action": "step", "axis": "X", "dir": 1, "inc": 0.1, "rate": 0.2})
        self.assertFalse(r_unh["ok"])
        self.assertIn("HOME", r_unh["message"].upper())
        self.assertTrue(self.app.jog_action({"action": "home"})["ok"])
        self.assertTrue(self.app.jog_dict()["all_homed"])

        be._step = lambda: None
        with be._lock:
            be._state.interp_state = "READING"
        r_run = self.app.jog_action({"action": "step", "axis": "X", "dir": 1, "inc": 0.1, "rate": 0.2})
        self.assertFalse(r_run["ok"])
        self.assertIn("RESET", r_run["message"])
        self.assertFalse(self.app.jog_action({"action": "spindle", "dir": "CW"})["ok"])
        self.assertFalse(self.app.jog_action({"action": "zero_axis", "axis": "X"})["ok"])

        with be._lock:
            be._state.interp_state = "IDLE"
            be._state.machine_on = False
        r_off = self.app.jog_action({"action": "step", "axis": "X", "dir": 1, "inc": 0.1, "rate": 0.2})
        self.assertFalse(r_off["ok"])
        self.assertIn("POWER", r_off["message"])
        self.assertFalse(self.app.jog_action({"action": "spindle", "dir": "CW"})["ok"])
        self.assertFalse(self.app.jog_action({"action": "coolant", "mode": "MAN"})["ok"])
        # OFF remains permitted even when powered off / E-STOP
        self.assertTrue(self.app.jog_action({"action": "spindle", "dir": "OFF"})["ok"])
        self.assertTrue(self.app.jog_action({"action": "coolant", "mode": "OFF"})["ok"])


class SetupTests(unittest.TestCase):
    def setUp(self):
        self.app = server.WebConsole(make_backend(demo=True))

    def tearDown(self):
        self.app.stop()

    def test_test_modes_carry_the_real_names_and_refuse_what_linuxcnc_cannot_do(self):
        # Names as on the real executive's SET UP screen (001.I03.12 in the emulator).
        names = {m["code"]: m["label"] for m in self.app.setup_dict()["test_modes"]}
        self.assertEqual(names, {"TM0": "NORMAL", "TM1": "RAPID OVERRIDE", "TM2": "Z AXIS INHIBIT",
                                 "TM3": "ALL INHIBIT", "TM4": "LAG DISPLAY", "TM5": "AXIS TRACKING"})
        for code in ("TM1", "TM2", "TM4", "TM5"):
            res = self.app.setup_action({"action": "code", "code": code})
            self.assertFalse(res["ok"], code)
            self.assertIn("not available", res["message"])
            self.assertEqual(self.app.core.setup_tm, "TM0")

    def test_an_edge_finder_sets_where_the_spindle_stands(self):
        b = self.app.backend
        self.app.mdi_action({"action": "run", "cmd": "G0 X3.0 Y1.0"})
        r = self.app.setup_action({"action": "touch_edge", "axis": "X", "at": -0.1})          # left of the block, a finder of 0.2
        self.assertTrue(r["ok"], r["message"])
        self.assertAlmostEqual(b.poll().pos_work[0], -0.1, places=4)
        self.assertNotAlmostEqual(b.poll().pos_work[1], -0.1, places=3)
        # the zero of another vise: the offset in use stays, and so does its place
        r = self.app.setup_action({"action": "touch_edge", "axis": "X", "at": -0.1, "index": 3})
        self.assertTrue(r["ok"], r["message"])
        self.assertEqual((b.poll().g5x_index, round(b.poll().pos_work[0], 4)), (1, -0.1))
        self.assertAlmostEqual(next(w for w in r["setup"]["wcs_table"] if w["index"] == 3)["x"], next(w for w in r["setup"]["wcs_table"] if w["index"] == 1)["x"], places=4)
        self.assertFalse(self.app.setup_action({"action": "touch_edge", "axis": "X", "at": 0, "index": 12})["ok"])
        for bad in ({"axis": "Z", "at": 0}, {"axis": "X"}, {"axis": "X", "at": "nan"}, {"axis": "", "at": 1}):
            self.assertFalse(self.app.setup_action({"action": "touch_edge", **bad})["ok"], bad)

    def test_zero_on_another_row_keeps_the_active_offset(self):
        b = self.app.backend
        st = b.poll()
        self.assertTrue(st.machine_on and st.all_homed and not st.estop)   # the demo starts ready
        active = st.g5x_index
        other = 3 if active != 3 else 2
        res = self.app.setup_action({"action": "zero_axis", "axis": "X", "index": other})
        self.assertTrue(res["ok"], res["message"])
        self.assertEqual(b.poll().g5x_index, active)

    def test_test_modes_units_switches_and_inhibit(self):
        self.assertEqual(self.app.setup_dict()["test_mode"], "TM0")
        self.assertTrue(self.app.setup_action({"action": "test_mode", "mode": "TM3"})["ok"])
        self.assertEqual(self.app.core.setup_tm, "TM3")
        self.assertTrue(self.app.setup_action({"action": "code", "code": "tm0"})["ok"])
        self.assertEqual(self.app.core.setup_tm, "TM0")

        self.assertTrue(self.app.setup_action({"action": "prog_inhibit", "inhibit": True})["ok"])
        self.assertTrue(self.app.editor_dict()["inhibited"])
        self.assertTrue(self.app.setup_action({"action": "code", "code": "PI0"})["ok"])
        self.assertFalse(self.app.editor_dict()["inhibited"])

        self.assertTrue(self.app.setup_action({"action": "optional_stop", "on": True})["ok"])
        self.assertTrue(self.app.setup_action({"action": "block_delete", "on": True})["ok"])
        d = self.app.setup_dict()
        self.assertTrue(d["optional_stop"])
        self.assertTrue(d["block_delete"])

        self.assertTrue(self.app.setup_action({"action": "units", "units": "mm"})["ok"])
        self.assertEqual(self.app.setup_dict()["units"], "mm")
        self.assertTrue(self.app.setup_action({"action": "code", "code": "SM0"})["ok"])
        self.assertEqual(self.app.setup_dict()["units"], "inch")

    def test_wcs_selection_offsets_and_safety_gates(self):
        r = self.app.setup_action({"action": "select_wcs", "index": 2})
        self.assertTrue(r["ok"], r)
        self.assertEqual(r["setup"]["wcs_name"], "G55")

        r = self.app.setup_action({"action": "set_offset", "index": 2, "mode": "origin", "x": 1.5, "y": -2.25})
        self.assertTrue(r["ok"], r)
        g55 = next(w for w in r["setup"]["wcs_table"] if w["index"] == 2)
        self.assertAlmostEqual(g55["x"], 1.5, places=4)
        self.assertAlmostEqual(g55["y"], -2.25, places=4)

        self.app.mdi_action({"action": "run", "cmd": "G0 X3.0 Y1.0"})
        r = self.app.setup_action({"action": "zero_axis", "axis": "XY", "index": 2})
        self.assertTrue(r["ok"], r)
        self.assertAlmostEqual(self.app.backend.poll().pos_work[0], 0.0, places=4)
        self.assertAlmostEqual(self.app.backend.poll().pos_work[1], 0.0, places=4)

        # Bad code refused
        self.assertFalse(self.app.setup_action({"action": "code", "code": "NOPE"})["ok"])

        # Safety gate blocks motion/offset changes when E-STOP / OFF / unhomed / running
        be = self.app.backend
        with be._lock:
            be._state.estop = True
        self.assertFalse(self.app.setup_action({"action": "select_wcs", "index": 1})["ok"])
        self.assertFalse(self.app.setup_action({"action": "units", "units": "mm"})["ok"])
        self.assertFalse(self.app.setup_action({"action": "zero_axis", "axis": "X"})["ok"])


class StatusTests(unittest.TestCase):
    def setUp(self):
        self.app = server.WebConsole(make_backend(demo=True))

    def tearDown(self):
        self.app.stop()

    def test_status_reports_limits_plc_and_clears_errors(self):
        be = self.app.backend
        be._record_error("Test joint following fault")
        self.app.core.set_notice("Operator check")

        st = self.app.status_dict()
        self.assertEqual([l["axis"] for l in st["limits"]], ["X", "Y", "Z"])
        self.assertIn("Test joint following fault", st["errors"])
        self.assertEqual(st["notice"], "Operator check")
        self.assertFalse(st["can"]["connected"])

        r = self.app.status_action({"action": "clear_errors"})
        self.assertTrue(r["ok"])
        self.assertEqual(r["status"]["errors"], [])
        self.assertEqual(r["status"]["notice"], "")

        r2 = self.app.status_action({"action": "clear_log"})
        self.assertTrue(r2["ok"])
        self.assertEqual(r2["status"]["plc_log"], [])


class AiTests(unittest.TestCase):
    def setUp(self):
        import os
        import tempfile
        from unittest import mock
        self.tmp = tempfile.TemporaryDirectory()
        self.env_patch = mock.patch.dict(
            os.environ,
            {"CONVOMILL_VOICE_CONFIG_DIR": self.tmp.name, "GEMINI_API_KEY": "", "GOOGLE_API_KEY": ""},
        )
        self.env_patch.start()
        import voice_assistant
        self.key_patch = mock.patch.object(voice_assistant, "resolve_gemini_api_key", return_value="")
        self.key_patch.start()
        self.app = server.WebConsole(make_backend(demo=True, program_dir=self.tmp.name))

    def tearDown(self):
        self.app.stop()
        self.key_patch.stop()
        self.env_patch.stop()
        self.tmp.cleanup()

    def test_ai_offline_local_edit_sessions_and_undo(self):
        d = self.app.ai_dict()
        self.assertTrue(d["available"], d.get("error"))
        self.assertFalse(d["has_api_key"])
        self.assertEqual(d["path_mode"], "auto")

        self.assertTrue(self.app.ai_action({"action": "mode", "mode": "dictate"})["ok"])
        self.assertEqual(self.app.ai_dict()["path_mode"], "dictate")
        self.assertFalse(self.app.ai_action({"action": "mode", "mode": "bad"})["ok"])

        before_blocks = len(self.app.editor_dict()["blocks"])
        res = self.app.ai_action({"action": "send", "text": "add a 2 by 1.5 frame mill 0.1 deep"})
        self.assertTrue(res["ok"], res)
        for _ in range(60):
            cur = self.app.ai_dict()
            if cur["state"] == "IDLE" and cur["turns"]:
                break
            time.sleep(0.05)
        cur = self.app.ai_dict()
        self.assertEqual(cur["state"], "IDLE")
        self.assertGreaterEqual(len(cur["turns"]), 1)
        self.assertGreater(len(self.app.editor_dict()["blocks"]), before_blocks)

        u = self.app.ai_action({"action": "undo"})
        self.assertTrue(u["ok"], u)
        self.assertEqual(len(self.app.editor_dict()["blocks"]), before_blocks)

        s1 = cur["active_session"]["id"]
        n_res = self.app.ai_action({"action": "new_session", "title": "Plate job"})
        self.assertTrue(n_res["ok"])
        self.assertNotEqual(n_res["ai"]["active_session"]["id"], s1)
        self.assertTrue(self.app.ai_action({"action": "switch_session", "id": s1})["ok"])
        self.assertEqual(self.app.ai_dict()["active_session"]["id"], s1)
        self.assertFalse(self.app.ai_action({"action": "cancel"})["ai"]["state"] == "BUSY")


class ExtCycleMenuTests(unittest.TestCase):
    def setUp(self):
        import tempfile
        self.tmp = tempfile.TemporaryDirectory()
        self.app = server.WebConsole(make_backend(demo=True, program_dir=self.tmp.name))

    def tearDown(self):
        self.app.stop()
        self.tmp.cleanup()

    def test_shared_table_matches_emit_and_ngc_exists(self):
        from dp_to_gcode import emit, ext_cycles

        em = emit.emit_specs() if hasattr(emit, "emit_specs") else emit._EXT_CYCLE_SPECS
        tbl = ext_cycles.emit_specs()
        self.assertEqual(set(tbl.keys()), set(range(1, 20)))
        self.assertEqual(tbl, em)
        ngc_dir = folders.REPO / "linuxcnc/subroutines"
        for g, (sub, _fields) in tbl.items():
            self.assertTrue((ngc_dir / f"{sub}.ngc").is_file(), f"Missing linuxcnc/subroutines/{sub}.ngc for G{g}")

    def test_served_specs_carry_cycles_groups_and_tooltips(self):
        ed = self.app.editor_dict()
        self.assertEqual(len(ed["events"]), 17)
        for ev in ed["events"]:
            self.assertTrue(ev.get("tooltip"), ev["id"])
        self.assertEqual(
            ed["cycle_groups"],
            ["Bowls & cones", "Slots & profiles", "Facing & bosses", "Holes, threads & edges"],
        )
        self.assertEqual([c["g"] for c in ed["cycles"]], list(range(1, 20)))
        for cyc in ed["cycles"]:
            self.assertTrue(cyc["tool"], cyc["g"])
            self.assertTrue(cyc["summary"], cyc["g"])
            self.assertIn("Tool:", cyc["tooltip"])
            self.assertIn("Required:", cyc["tooltip"])
            self.assertEqual(cyc["required"], ["Z"])
            letters = {f["letter"] for f in cyc["fields"]}
            self.assertNotIn("G", letters)
            z_field = next(f for f in cyc["fields"] if f["letter"] == "Z")
            self.assertEqual(z_field["hint"], "")
            self.assertTrue(z_field["required"])

    def test_npt_program_and_bad_or_missing_g_row(self):
        import shutil

        src = folders.REPO / "tests/programs/one-thing/npt_pipe_threads.dp"
        shutil.copy(src, Path(self.tmp.name) / src.name)
        self.assertTrue(self.app.catalog_action({"action": "load", "name": src.name})["ok"])
        ed = self.app.editor_dict()
        x_rows = [b for b in ed["blocks"] if b["event_id"] == "X"]
        self.assertEqual(len(x_rows), 5)
        self.assertTrue(all(b["cycle_g"] == 19 and b["title"] == "NPT THREAD" for b in x_rows))

        n6 = next(b for b in x_rows if b["seq"] == "6")
        n10_before = next(b["line"] for b in x_rows if b["seq"] == "10")
        upd = self.app.edit({"action": "update", "seq": "6", "event_id": "X", "fields": {**n6["fields"], "Z": "-0.4"}})
        self.assertTrue(upd["ok"], upd)
        n6_after = next(b for b in upd["editor"]["blocks"] if b["seq"] == "6")
        n10_after = next(b["line"] for b in upd["editor"]["blocks"] if b["seq"] == "10")
        self.assertEqual(n6_after["fields"]["Z"], "-0.4")
        self.assertEqual(n10_after, n10_before)

        ins_no_g = self.app.edit({"action": "insert", "after_seq": "21", "event_id": "X", "fields": {"Z": "-0.25"}})
        self.assertTrue(ins_no_g["ok"], ins_no_g)
        bad1 = next(b for b in ins_no_g["editor"]["blocks"] if b["seq"] == ins_no_g["seq"])
        self.assertIsNone(bad1["cycle_g"])
        self.assertEqual(bad1["title"], "EXTENDED CYCLE")

        ins_g99 = self.app.edit({"action": "insert", "after_seq": ins_no_g["seq"], "event_id": "X", "fields": {"G": "99", "Z": "-0.25"}})
        self.assertTrue(ins_g99["ok"], ins_g99)
        bad2 = next(b for b in ins_g99["editor"]["blocks"] if b["seq"] == ins_g99["seq"])
        self.assertIsNone(bad2["cycle_g"])
        self.assertEqual(bad2["title"], "EXTENDED CYCLE")
        self.assertTrue(any("G99" in p for p in bad2["problems"]), bad2["problems"])

    def test_x_cycle_direction_and_thread_hand_labels(self):
        from dp_to_gcode import ext_cycles

        ed = self.app.editor_dict()
        by_g = {c["g"]: c for c in ed["cycles"]}
        dir_gs = (1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 17)
        for g in dir_gs:
            d_field = next(f for f in by_g[g]["fields"] if f["letter"] == "D")
            self.assertEqual(d_field["desc"], "Direction (0 CW, 1 CCW)", f"G{g}")
            self.assertEqual(d_field["hint"], "0", f"G{g}")
            self.assertEqual(d_field["hint_note"], "Blank: 0 (CW)", f"G{g}")
            spec_d = ext_cycles.EXT_CYCLE_BY_G[g].field("D")
            self.assertEqual(spec_d.choices, (("0", "0 - CW"), ("1", "1 - CCW")), f"G{g}")

        for g in (14, 19):
            d_field = next(f for f in by_g[g]["fields"] if f["letter"] == "D")
            self.assertEqual(d_field["desc"], "Thread hand (0 RH, 1 LH)", f"G{g}")
            self.assertEqual(d_field["hint"], "0", f"G{g}")
            self.assertEqual(d_field["hint_note"], "Blank: 0 (right-hand thread)", f"G{g}")

    def test_program_dict_and_catalog_preview_include_x_labels_and_ctx(self):
        dp_path = Path(self.tmp.name) / "XSLOT.dp"
        dp_path.write_text(
            "(XSLOT)\n"
            "N1(T)SLOT DEMO$\n"
            "N2(9)T3S1200M3$\n"
            "N3(0)X0Y0Z0.5F10.$\n"
            "N4(X)G5X1.Y1.Z-0.2W0.1L1.5H0.5$\n"
            "N5(9)M5$\n"
            "N6(9)M30$\n"
            "END\n",
            encoding="utf-8",
        )
        cat_pv = self.app.catalog_preview("XSLOT.dp")
        self.assertTrue(cat_pv["ok"], cat_pv.get("error"))
        cat_x = next(ev for ev in cat_pv["events"].values() if ev["event"] == "X")
        self.assertEqual(cat_x["cycle_g"], 5)
        self.assertEqual(cat_x["cycle_name"], "ROUNDED SLOT")
        self.assertEqual(cat_x["cycle_label"], "X5 ROUNDED SLOT")
        self.assertEqual(cat_x["title"], "X5 ROUNDED SLOT")

        self.assertTrue(self.app.catalog_action({"action": "load", "name": "XSLOT.dp"})["ok"])
        prog = self.app.program_dict()
        prog_x = next(ev for ev in prog["events"].values() if ev["event"] == "X")
        self.assertEqual(prog_x["cycle_g"], 5)
        self.assertEqual(prog_x["cycle_name"], "ROUNDED SLOT")
        self.assertEqual(prog_x["cycle_label"], "X5 ROUNDED SLOT")
        self.assertEqual(prog_x["title"], "X5 ROUNDED SLOT")
        self.assertEqual(prog_x["ctx"]["tool"], 3)
        self.assertGreater(prog_x["ctx"]["tool_dia"], 0)
        self.assertEqual(prog_x["ctx"]["rpm"], 1200)
        self.assertEqual(prog_x["ctx"]["feed"], 10)
        self.assertEqual(prog_x["ctx"]["units"], "inch")


class SegmentToolAndProfileTests(unittest.TestCase):
    def setUp(self):
        import shutil
        import tempfile
        self.tmp = tempfile.TemporaryDirectory()
        progs = folders.ALL_PROGRAMS
        for name in (
            "seal_housing_not_complete.dp",
            "ALU2X2FH.dp",
            "ALU2X2FH.cad.json",
            "oval_ball_bowl.dp",
            "chamfer_and_countersink.dp",
            "tslot_fixture_plate.dp",
            "helical_bore_and_thread.dp",
        ):
            shutil.copy(progs / name, Path(self.tmp.name) / name)
        self.app = server.WebConsole(make_backend(demo=True, program_dir=self.tmp.name))

    def tearDown(self):
        self.app.stop()
        self.tmp.cleanup()

    def test_finish_spindle_modes_units_and_rapid_time(self):
        code = ("G21 S1200 M3\nG0 X25.4\nG1X50.8F254\nS2400 X76.2 (M5)\n"
                "M4 X101.6\nM5 X127\nM3 G95 X152.4 F0.1\nG94 G1 X177.8 F254\n")
        segs = server._segments_result(server.parse_gcode_segments(code), gcode=code, max_ips=2)["segments"]
        self.assertEqual(segs[0]["type"], "rapid")
        self.assertNotIn("feed_ipm", segs[0])
        self.assertAlmostEqual(segs[0]["turns"], 10)
        self.assertAlmostEqual(segs[1]["feed_ipm"], 10)
        self.assertAlmostEqual(segs[1]["turns"], 120)
        self.assertEqual(segs[2]["rpm"], 2400)
        self.assertEqual(segs[3]["rpm"], -2400)
        self.assertAlmostEqual(segs[3]["turns"], -240)
        for s in segs[4:6]:
            self.assertNotIn("rpm", s)
        self.assertAlmostEqual(segs[6]["feed_ipm"], 10)

    def test_finish_tool_table_and_ball_groove(self):
        self.assertEqual(server.parse_tool_profile("[BALL] [FLUTES 4] 2 flute")["flutes"], 4)
        self.assertEqual(server.parse_tool_profile("1/4 3-flute ball")["flutes"], 3)
        self.assertEqual(server.parse_tool_profile("1/4 flute length")["flutes"], 0)
        pv = self.app.catalog_preview("seal_housing_not_complete.dp")
        self.assertEqual(pv["tool_profiles"]["30"]["shape"], "ball")
        segs = pv["result"]["segments"]
        groove = [s for s in segs if s["tool"] == 30 and s["type"] == "feed"]
        self.assertTrue(groove)
        self.assertEqual({(s["feed_ipm"], s["rpm"]) for s in groove}, {(12, 5000)})
        # A diagonal move out of the groove would notch its right-hand rim.
        for s in groove:
            if s["start"][2] != s["end"][2]:
                self.assertEqual(s["start"][:2], s["end"][:2])
        self.assertEqual({s["feed_ipm"] for s in segs if s["tool"] == 7 and s["type"] == "feed"}, {6, 16})

    def test_finish_feed_is_specific_to_the_last_contour(self):
        code = ("G20 S4000 M3\no<dp_circle> call [2.5] [2] [1.375] [-0.6] [0.1] [0.5] "
                "[3] [0] [14] [6] [0.2] [0.01] [9] [0] [0]\n")
        moves = server._segments_result(server.parse_gcode_segments(code), gcode=code)["segments"]
        passes = [s["feed_ipm"] for s in moves if "arc" in s]
        self.assertEqual(set(passes), {14, 9})
        self.assertEqual(passes[-1], 9)

    def test_segments_carry_nonzero_per_segment_tool_ids(self):
        cat_pv = self.app.catalog_preview("ALU2X2FH.dp")
        self.assertTrue(cat_pv["ok"], cat_pv.get("error"))
        cat_tools = {s["tool"] for s in cat_pv["result"]["segments"]}
        self.assertIn(7, cat_tools)
        self.assertIn(1, cat_tools)
        self.assertIn("tool_profiles", cat_pv)

        self.assertTrue(self.app.catalog_action({"action": "load", "name": "ALU2X2FH.dp"})["ok"])
        prog = self.app.program_dict()
        prog_tools = [s["tool"] for s in prog["result"]["segments"]]
        self.assertIn(7, prog_tools)
        self.assertIn(1, prog_tools)
        self.assertTrue(all(t in (7, 1) for t in prog_tools), prog_tools)
        self.assertIn("tool_profiles", prog)
        self.assertIn("7", prog["tool_profiles"])
        self.assertIn("1", prog["tool_profiles"])

        ed = self.app.editor_dict()
        self.assertIn("tool_profiles", ed)
        pv_edit = self.app.edit({
            "action": "preview",
            "insert": True,
            "after_seq": "5",
            "event_id": "0",
            "fields": {"X": "0.5", "Y": "0.5", "Z": "0.2"},
        })
        self.assertTrue(pv_edit["ok"], pv_edit)
        ed_seg_tools = {s["tool"] for s in pv_edit["result"]["segments"]}
        self.assertIn(7, ed_seg_tools)
        self.assertIn(1, ed_seg_tools)
        self.assertIn("tool_profiles", pv_edit)

        self.assertTrue(self.app.tools_action({"action": "load", "tool": 3})["ok"])
        mdi_pv = self.app.mdi_action({"action": "preview", "cmd": "0 X1 Y1"})
        self.assertTrue(mdi_pv["ok"], mdi_pv)
        self.assertTrue(all(s["tool"] == 3 for s in mdi_pv["result"]["segments"]))
        self.assertIn("3", mdi_pv["tool_profiles"])
        mdi_run = self.app.mdi_action({"action": "run", "cmd": "0 X1.2 Y1.2"})
        self.assertTrue(mdi_run["ok"], mdi_run)
        self.assertTrue(all(s["tool"] == 3 for s in mdi_run["result"]["segments"]))
        self.assertIn("3", mdi_run["tool_profiles"])

    def test_parse_tool_profile_tags_and_natural_comments(self):
        p_ball = server.parse_tool_profile("[BALL] finish endmill", 0.25)
        self.assertEqual(p_ball["shape"], "ball")
        self.assertEqual(p_ball["diameter"], 0.25)
        self.assertTrue(p_ball["explicit"])

        p_bull = server.parse_tool_profile("[BULL R0.05] roughing", 0.5)
        self.assertEqual(p_bull["shape"], "bull")
        self.assertAlmostEqual(p_bull["corner_radius"], 0.05)
        self.assertTrue(p_bull["explicit"])

        p_cham = server.parse_tool_profile("[CHAMFER 90 T0.02] spot", 0.375)
        self.assertEqual(p_cham["shape"], "chamfer")
        self.assertAlmostEqual(p_cham["tip_angle"], 90.0)
        self.assertAlmostEqual(p_cham["tip_dia"], 0.02)
        self.assertTrue(p_cham["explicit"])

        p_drill = server.parse_tool_profile("[DRILL 118] twist", 0.125)
        self.assertEqual(p_drill["shape"], "drill")
        self.assertAlmostEqual(p_drill["tip_angle"], 118.0)
        self.assertTrue(p_drill["explicit"])

        p_tslot = server.parse_tool_profile("[TSLOT H0.25 N0.25] undercut", 0.75)
        self.assertEqual(p_tslot["shape"], "tslot")
        self.assertAlmostEqual(p_tslot["head_height"], 0.25)
        self.assertAlmostEqual(p_tslot["neck_dia"], 0.25)
        # a dovetail cutter's angle, for the picture of what it cuts under the metal
        self.assertEqual([server.parse_tool_profile(c, 0.75)["tip_angle"] for c in ("3/4 60-deg dovetail cutter", "[TSLOT H0.3] 45 deg dovetail", "3/4 dovetail cutter", "1/2 T-slot cutter 60 deg")], [60.0, 45.0, 0.0, 0.0])
        self.assertTrue(p_tslot["explicit"])

        p_flat = server.parse_tool_profile("[FLAT] 1/2 endmill", 0.5)
        self.assertEqual(p_flat["shape"], "flat")
        self.assertTrue(p_flat["explicit"])

        cases = [
            ("1/4 ball nose", "ball", None),
            ("1/2 bullnose cutter", "bull", None),
            ("3/8 corner rad mill", "bull", None),
            ("60-deg chamfer mill", "chamfer", 60.0),
            ("82 deg countersink", "chamfer", 82.0),
            ("spot drill", "chamfer", 90.0),
            ("45 deg v-bit", "chamfer", 45.0),
            ("1/8 engraving cutter, 30 deg, 0.005 tip", "chamfer", 30.0),
            ("carbide engraver", "chamfer", 60.0),
            ("0.010 engraving end mill", "flat", None),
            ("3/4 t-slot cutter", "tslot", None),
            ("tslot tool", "tslot", None),
            ("keyseat cutter", "tslot", None),
            ("60-deg single-point thread mill", "tslot", None),
            ("stub drill", "drill", 118.0),
            ("quarter endmill", "flat", None),
        ]
        for cmt, exp_shape, exp_ang in cases:
            pr = server.parse_tool_profile(cmt, 0.5)
            self.assertEqual(pr["shape"], exp_shape, cmt)
            self.assertFalse(pr["explicit"], cmt)
            if exp_ang is not None:
                self.assertAlmostEqual(pr["tip_angle"], exp_ang, msg=cmt)

        tools_payload = self.app.tools_dict()
        self.assertTrue(all("profile" in t for t in tools_payload["tools"]))

    def test_infer_gcode_tool_profiles_and_explicit_overrides(self):
        base = {
            1: server.parse_tool_profile("untagged endmill", 0.5),
            2: server.parse_tool_profile("untagged endmill", 0.5),
            3: server.parse_tool_profile("untagged endmill", 0.5),
            4: server.parse_tool_profile("untagged endmill", 0.375),
            5: server.parse_tool_profile("[FLAT] keep flat", 0.5),
            6: server.parse_tool_profile("[BALL] keep ball", 0.5),
        }
        gcode = "\n".join([
            "G20",
            "T1 M6",
            "o<dp_oval_bowl> call [0] [0] [0] [-0.3] [2.0] [1.2] [0.05] [0.05] [0] [12] [6] [0.5] [0]",
            "T2 M6",
            "o<dp_chamfer> call [0] [0] [0.95] [0.06] [60] [0.04] [0] [0.1] [0.5] [0] [12] [6] [0]",
            "T3 M6",
            "o<dp_tslot> call [-1.5] [0] [1.5] [0] [0.75] [-0.45] [-0.2] [0.15] [0.1] [0.5] [0.4] [0.08] [10] [5] [7]",
            "T4 M6",
            "o<dp_thread_mill> call [0] [0] [0.75] [0.0625] [-0.5] [0.1] [0.5] [0] [0] [2] [10] [10]",
            "T5 M6",
            "o<dp_oval_bowl> call [0] [0] [0] [-0.3] [2.0] [1.2] [0.05] [0.05] [0] [12] [6] [0.5] [0]",
            "T6 M6",
            "o<dp_chamfer> call [0] [0] [0.5] [0.05] [90] [0.02] [0] [0.1] [0.5] [0] [12] [6] [0]",
        ])
        inferred = server.infer_gcode_tool_profiles(gcode, base)
        self.assertEqual(inferred["1"]["shape"], "ball")
        self.assertEqual(inferred["2"]["shape"], "chamfer")
        self.assertAlmostEqual(inferred["2"]["tip_angle"], 60.0)
        self.assertAlmostEqual(inferred["2"]["tip_dia"], 0.04)
        self.assertEqual(inferred["3"]["shape"], "tslot")
        self.assertAlmostEqual(inferred["3"]["head_height"], 0.15)
        self.assertAlmostEqual(inferred["3"]["neck_dia"], 0.3)
        self.assertEqual(inferred["4"]["shape"], "tslot")
        self.assertAlmostEqual(inferred["4"]["head_height"], 0.0625 * 0.85, places=5)
        self.assertAlmostEqual(inferred["4"]["neck_dia"], 0.375 * 0.55, places=5)
        # the check under a ledge has to know that these are guesses from the program
        self.assertEqual([inferred[n].get("from") for n in "1234"], [None, None, "slot", "thread"])
        self.assertEqual(inferred["5"]["shape"], "flat")
        self.assertTrue(inferred["5"]["explicit"])
        self.assertEqual(inferred["6"]["shape"], "ball")
        self.assertTrue(inferred["6"]["explicit"])

        # so does a thread mill whose head is given in brackets: it cuts no ledge, and the page must not wait for one
        table = [unittest.mock.Mock(tool=9, comment="[TSLOT H0.05 N0.16] thread mill", diameter=0.24), unittest.mock.Mock(tool=8, comment="[TSLOT H0.2 N0.2] T-slot cutter", diameter=0.5)]
        given = server.infer_gcode_tool_profiles("", server.WebConsole._base_tool_profiles(unittest.mock.Mock(backend=unittest.mock.Mock(read_tool_table=lambda: table))))
        self.assertEqual([(given[n].get("from"), given[n]["head_height"]) for n in "98"], [("thread", 0.05), (None, 0.2)])

        # Synthetic prompt-order chamfer & 11-arg tslot + metric G21 scaling
        metric_base = {
            7: server.parse_tool_profile("", 12.7),
            8: server.parse_tool_profile("", 12.7),
        }
        metric_gcode = "\n".join([
            "G21",
            "T7 M6",
            "o<dp_chamfer> call [0] [0] [20] [1.0] [0.508] [90]",
            "T8 M6",
            "o<dp_tslot> call [0] [0] [50] [0] [15.24] [-10] [-5] [2] [2] [10] [5.08]",
        ])
        m_inf = server.infer_gcode_tool_profiles(metric_gcode, metric_base, ini_is_metric=True)
        self.assertAlmostEqual(m_inf["7"]["diameter"], 0.5, places=5)
        self.assertEqual(m_inf["7"]["shape"], "chamfer")
        self.assertAlmostEqual(m_inf["7"]["tip_angle"], 90.0)
        self.assertAlmostEqual(m_inf["7"]["tip_dia"], 0.02, places=5)
        self.assertEqual(m_inf["8"]["shape"], "tslot")
        self.assertAlmostEqual(m_inf["8"]["head_height"], 0.2, places=5)
        self.assertAlmostEqual(m_inf["8"]["neck_dia"], 0.3, places=5)

        # Real catalog programs trigger inference end-to-end
        self.assertEqual(self.app.catalog_preview("oval_ball_bowl.dp")["tool_profiles"]["3"]["shape"], "ball")
        ch_pv = self.app.catalog_preview("chamfer_and_countersink.dp")["tool_profiles"]["7"]
        self.assertEqual(ch_pv["shape"], "chamfer")
        self.assertAlmostEqual(ch_pv["tip_angle"], 90.0)
        self.assertEqual(self.app.catalog_preview("tslot_fixture_plate.dp")["tool_profiles"]["7"]["shape"], "tslot")

    def test_editor_preview_is_none_for_unmodified_loaded_dp_with_blank_lines(self):
        dp_path = Path(self.tmp.name) / "FORMATTED.dp"
        dp_path.write_text(
            "(FORMATTED)\n\n"
            "N0010(T)SPACED PROGRAM$\n\n"
            "N0020(9)T3 S1200 M3$\n"
            "N0030(0)X0.0 Y0.0 Z0.5 F10.$\n"
            "N0040(9)M5$\n"
            "N0050(9)M30$\n"
            "END\n",
            encoding="utf-8",
        )
        res = self.app.catalog_action({"action": "load", "name": "FORMATTED.dp"})
        self.assertTrue(res["ok"], res)
        ed = self.app.editor_dict()
        self.assertTrue(ed["valid"])
        self.assertIsNone(ed["preview"], "unmodified loaded .dp should not trigger NOT LOADED preview")

    def test_state_sim_exposes_monotonic_seg_progress_and_run_id(self):
        self.assertTrue(self.app.command("simulate", True)["ok"])
        st0 = self.app.state_dict(self.app.backend.poll())["sim"]
        for key in ("seg_idx", "seg_t", "run_id", "done"):
            self.assertIn(key, st0)

        self.assertTrue(self.app.command("cycle_start")["ok"])
        st1 = self.app.state_dict(self.app.backend.poll())["sim"]
        self.assertTrue(st1["active"])
        self.assertFalse(st1["done"])
        run_id_1 = st1["run_id"]
        self.assertGreater(run_id_1, 0)
        self.assertEqual(st1["seg_idx"], 0)

        prev_u = st1["seg_idx"] + st1["seg_t"]
        progressed = False
        for _ in range(40):
            self.app.core.step_dry_run(dt_override=0.05)
            st_mid = self.app.state_dict(self.app.backend.poll())["sim"]
            u = st_mid["seg_idx"] + (0.0 if st_mid["done"] else st_mid["seg_t"])
            self.assertGreaterEqual(u, prev_u - 1e-4)
            if u > prev_u + 1e-4:
                progressed = True
            prev_u = u
            if st_mid["done"]:
                break
        self.assertTrue(progressed, "dry run sim seg_idx/seg_t should advance monotonically")

        # Complete run, then restart and confirm run_id increments and seg_idx resets to 0
        for _ in range(400):
            if self.app.core.gfx_sim_done:
                break
            self.app.core.step_dry_run(dt_override=0.25)
        st_done = self.app.state_dict(self.app.backend.poll())["sim"]
        self.assertTrue(st_done["done"])
        self.assertFalse(st_done["active"])

        self.assertTrue(self.app.command("cycle_start")["ok"])
        st2 = self.app.state_dict(self.app.backend.poll())["sim"]
        self.assertTrue(st2["active"])
        self.assertFalse(st2["done"])
        self.assertEqual(st2["run_id"], run_id_1 + 1)
        self.assertEqual(st2["seg_idx"], 0)
        self.assertAlmostEqual(st2["seg_t"], 0.0, places=4)


if __name__ == "__main__":
    unittest.main()
