"""Unit and HTTP integration tests for server/machine (v3)."""
from __future__ import annotations

import io
import json
import sys
import time
import unittest
import urllib.request
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
# the repository root, for `from dp_to_gcode import ...`
REPO_DIR = folders.REPO

from console_core import AUTHENTIC_EVENTS, KEYS, ConsoleCore  # noqa: E402
from lcnc_backend import MockBackend  # noqa: E402


class TestConsoleCoreAndRenderer(unittest.TestCase):
    def setUp(self):
        self.backend = MockBackend()
        self.core = ConsoleCore(self.backend)

    def test_start_menu_and_mode_transitions(self):
        self.assertEqual(self.core.mode, "START")
        self.core.press_key("MODE SELECT")
        self.assertEqual(self.core.mode, "MENU")
        self.core.press_key("0")
        self.assertEqual(self.core.mode, "JOG")
        self.core.press_key("MODE SELECT")
        self.core.press_key("C")
        self.assertEqual(self.core.mode, "CATALOG")
        self.core.press_key("MODE SELECT")
        self.core.press_key("T")
        self.assertEqual(self.core.mode, "TERMINAL")
        self.core.press_key("ISO ASSIST")
        self.assertTrue(self.core.iso_assist)
        self.core.press_key("RESET")
        self.assertFalse(self.core.iso_assist)

        # Held E-stop blocks RESET; releasing E-stop lets RESET enable servos
        self.core.set_estop(True)
        self.assertTrue(self.backend.poll().estop)
        self.core.press_key("RESET")
        self.assertFalse(self.backend.poll().machine_on)
        self.core.set_estop(False)
        self.core.press_key("RESET")
        st_on = self.backend.poll()
        self.assertFalse(st_on.estop)
        self.assertTrue(st_on.machine_on)

    def test_jog_rate_step_handwheel_distance_and_reference(self):
        self.core.press_key("0")  # JOG
        self.core.press_key("7")  # 7-0.1000 INCH step
        self.core.jog("X+", True)
        self.core.jog("X+", False)
        self.assertAlmostEqual(self.backend.poll().pos_work[0], 0.1, places=4)
        self.assertEqual(self.core.jog_step_key, "7")

        # Continuous speed key 2-FAST clears step mode
        self.core.press_key("2")
        self.assertEqual(self.core.jog_step_key, "")
        self.core.press_key("7")

        # Select handwheel (Y axis on second SOFT 1 press)
        self.core.press_key("SOFT 1")  # X
        self.core.press_key("SOFT 1")  # Y
        self.assertEqual(self.core.handwheel_axis, 1)
        self.core.turn_handwheel(3)
        self.assertAlmostEqual(self.backend.poll().pos_work[1], 0.3, places=4)

        # Reference zero (R + Z+)
        self.core.press_key("R")
        self.core.jog("Z+", True)
        self.assertTrue(self.backend.poll().homed[2])
        self.core.press_key("R")

    def test_learn_mdi_dp_and_gcode(self):
        self.core.press_key("MODE SELECT")
        self.core.press_key("7")  # LEARN / MDI
        self.assertEqual(self.core.mode, "LEARN")
        for ch in "G0X1.25Y-0.5":
            self.core.press_key(ch)
        self.core.press_key("ENTER")
        st = self.backend.poll()
        self.assertAlmostEqual(st.pos_work[0], 1.25, places=4)
        self.assertAlmostEqual(st.pos_work[1], -0.5, places=4)

        n_before = len(self.core.prog_blocks)
        self.core.press_key("SOFT 3")
        self.assertEqual(len(self.core.prog_blocks), n_before + 1)

        for ch in "(0)X2.Y1.":
            self.core.press_key(ch)
        self.core.press_key("SOFT 1")
        st = self.backend.poll()
        self.assertAlmostEqual(st.pos_work[0], 2.0, places=4)
        self.assertAlmostEqual(st.pos_work[1], 1.0, places=4)


    def test_catalog_graphics_fault(self):
        self.core.press_key("C")  # CATALOG
        self.assertEqual(self.core.mode, "CATALOG")
        files = self.backend.list_catalog()
        if files:
            self.core.press_key("SOFT 2")  # LOAD PART
            self.assertEqual(self.core.mode, "AUTO")
            self.core.press_key("SOFT 2")  # GRAPHICS DISPLAY
            self.assertEqual(self.core.mode, "GRAPHICS")
            self.core.press_key("SOFT 4")  # ISO view
            self.assertEqual(self.core.gfx_view, "ISO")
            self.core.press_key("SOFT 5")  # ZOOM +
            self.assertGreater(self.core.gfx_zoom, 1.0)
        self.core.press_key("FAULT/STATUS")
        self.assertEqual(self.core.mode, "FAULT")


class TestAxisSync(unittest.TestCase):
    def test_parse_sync_payload_and_should_sync_stat_file(self):
        import axis_sync

        self.assertIsNone(axis_sync.parse_sync_payload(""))
        self.assertIsNone(axis_sync.parse_sync_payload("no-tab-here"))
        self.assertIsNone(axis_sync.parse_sync_payload("\t/tmp/foo.ngc"))
        self.assertEqual(
            axis_sync.parse_sync_payload("123456\t/tmp/P0000001.ngc\n"),
            ("123456", "/tmp/P0000001.ngc"),
        )

        self.assertFalse(axis_sync.should_sync_stat_file("", None, "", "/tmp/axis_td"))
        self.assertFalse(axis_sync.should_sync_stat_file("/tmp/a.ngc", "/tmp/a.ngc", "", "/tmp/axis_td"))
        self.assertFalse(axis_sync.should_sync_stat_file("/tmp/a.ngc", None, "/tmp/a.ngc", "/tmp/axis_td"))
        self.assertFalse(
            axis_sync.should_sync_stat_file("/tmp/axis_td/pipe/a.ngc", None, "", "/tmp/axis_td")
        )
        self.assertTrue(
            axis_sync.should_sync_stat_file("/tmp/dppanel/P0000001.ngc", "/usr/share/axis/images/axis.ngc", "", "/tmp/axis_td")
        )

    def test_notify_axis_open_writes_sync_file_atomically(self):
        import os
        import tempfile
        from unittest import mock
        from lcnc_backend import LinuxCNCBackend

        with tempfile.TemporaryDirectory() as td:
            sync_file = Path(td) / "axis-sync"
            ready_file = Path(str(sync_file) + ".ready")
            ready_file.write_text("ready\n", encoding="utf-8")
            ngc_file = Path(td) / "P0000001.ngc"
            ngc_file.write_text("G0 X0 Y0\nM2\n", encoding="utf-8")

            backend = LinuxCNCBackend.__new__(LinuxCNCBackend)
            with mock.patch.dict(os.environ, {"CONVOMILL_AXIS_SYNC_FILE": str(sync_file), "DISPLAY": ":0"}):
                with mock.patch("lcnc_backend.subprocess.run") as mock_run:
                    backend._notify_axis_open(str(ngc_file))
                    mock_run.assert_not_called()

            import axis_sync
            parsed = axis_sync.parse_sync_payload(sync_file.read_text(encoding="utf-8"))
            self.assertIsNotNone(parsed)
            tok, path = parsed
            self.assertTrue(tok.isdigit())
            self.assertEqual(path, str(ngc_file.resolve()))


class TestGcodePreview(unittest.TestCase):
    def test_g91_1_arc_center_mode_and_block_dp_continuous(self):
        import math
        from gcode_preview import parse_gcode_segments, project_point
        from lcnc_backend import validate_dp_program

        block_dp = "\n".join([
            "(BLOCK)",
            "N1(T)10-26-2011$",
            "N4T1M06",
            "N5S690M03",
            "N8G00X0.0Y-1.2875",
            "N9Z1.",
            "N10Z.1",
            "N11G01Z-.6F50.",
            "N12G41Y-1.1875F2.8",
            "N13X-1.25",
            "N14G17",
            "N15G02X-1.6875Y-.75I-1.25J-.75",
            "N16G01Y.75",
            "N17G02X-1.25Y1.1875I-1.25J.75",
            "N18G01X1.25",
            "N19G02X1.6875Y.75I1.25J.75",
            "N20G01Y-.75",
            "N21G02X1.25Y-1.1875I1.25J-.75",
            "N22G01X0.0",
            "N23G40Y-1.2875",
            "N24G00Z1.",
            "N25M30",
            "E",
        ])
        res = validate_dp_program(block_dp, units="inch", name="block.dp")
        segs = parse_gcode_segments(res.gcode)
        self.assertGreater(len(segs), 20)

        feed_segs = [s for s in segs if s.kind == "feed"]
        self.assertGreater(len(feed_segs), 10)
        for prev, cur in zip(feed_segs, feed_segs[1:]):
            self.assertLess(math.hypot(prev.x1 - cur.x0, prev.y1 - cur.y0), 1e-4)
            self.assertLess(abs(prev.z1 - cur.z0), 1e-4)

        xs = [v for s in segs for v in (s.x0, s.x1)]
        ys = [v for s in segs for v in (s.y0, s.y1)]
        zs = [v for s in segs for v in (s.z0, s.z1)]
        self.assertGreaterEqual(min(xs), -1.70)
        self.assertLessEqual(max(xs), 1.70)
        self.assertGreaterEqual(min(ys), -1.30)
        self.assertLessEqual(max(ys), 1.20)
        self.assertGreaterEqual(min(zs), -0.61)
        self.assertLessEqual(max(zs), 1.01)

        # ISO matches Gremlin mill-front orientation (+X right-down, +Y up-right, +Z up)
        px_x, py_x = project_point(1.0, 0.0, 0.0, "ISO")
        px_y, py_y = project_point(0.0, 1.0, 0.0, "ISO")
        px_z, py_z = project_point(0.0, 0.0, 1.0, "ISO")
        self.assertGreater(px_x, 0.0)
        self.assertLess(py_x, 0.0)
        self.assertGreater(px_y, 0.0)
        self.assertGreater(py_y, 0.0)
        self.assertAlmostEqual(px_z, 0.0, places=5)
        self.assertGreater(py_z, 0.5)

    def test_dp_frame_and_circle_subroutine_extents_and_r_arc(self):
        from gcode_preview import parse_gcode_segments

        gcode = (
            "G17 G90 G91.1\n"
            "G0 X0 Y0 Z0.5\n"
            "o<dp_frame> call [1.0] [0.75] [2.0] [1.5] [0.25] [-0.1] [0.1] [0.5]\n"
            "o<dp_circle> call [1.0] [0.75] [0.7] [-0.15] [0.1] [0.5]\n"
            "G0 X0 Y0 Z0.1\n"
            "G2 X1.0 Y0.0 R0.5 F10.\n"
        )
        segs = parse_gcode_segments(gcode)
        # dp_frame center=(1.0,0.75), w=2.0, h=1.5 -> X in [0.0, 2.0], Y in [0.0, 1.5]
        # dp_circle center=(1.0,0.75), dia=0.7 (rad=0.35) -> stays inside [0.65..1.35] x [0.40..1.10]
        xs = [v for s in segs for v in (s.x0, s.x1)]
        ys = [v for s in segs for v in (s.y0, s.y1)]
        self.assertAlmostEqual(min(xs), 0.0, places=3)
        self.assertAlmostEqual(max(xs), 2.0, places=3)
        self.assertAlmostEqual(min(ys), 0.0, places=3)
        self.assertAlmostEqual(max(ys), 1.5, places=3)

    def test_drill_cycles_bolt_circle_and_cavity_subroutines(self):
        import math
        from gcode_preview import load_program_segments, parse_gcode_segments

        drill_path = folders.REPO / "tests/programs/one-thing/drill_cycles.dp"
        segs, _txt = load_program_segments(drill_path, units="inch")
        feed_segs = [s for s in segs if s.kind == "feed"]
        plunge_segs = [s for s in feed_segs if s.z1 < s.z0]
        retract_feeds = [s for s in feed_segs if s.z1 > s.z0]
        self.assertEqual(len({(round(s.x0, 4), round(s.y0, 4), s.line) for s in plunge_segs}), 13)
        self.assertEqual(len(plunge_segs), 28)          # (some of them in pecks: held against LinuxCNC's own in test_page_minutes.py)
        self.assertEqual(len(retract_feeds), 4)
        for s in feed_segs:
            self.assertAlmostEqual(s.x0, s.x1, places=5)
            self.assertAlmostEqual(s.y0, s.y1, places=5)
            self.assertGreaterEqual(s.x0, 0.5)
            self.assertLessEqual(s.x0, 3.5)
            self.assertGreaterEqual(s.y0, 0.5)
            self.assertLessEqual(s.y0, 2.5)
        self.assertAlmostEqual(min(s.z1 for s in plunge_segs), -0.75, places=4)

        bc_segs = parse_gcode_segments(
            "G17 G90 G91.1\nG0 X0 Y0 Z0.5\n"
            "o<dp_bolt_circle> call [2.0] [1.5] [1.0] [0] [6] [360] [2] [-0.5] [0.1] [0.5]\n"
        )
        bc_feeds = [s for s in bc_segs if s.kind == "feed"]
        self.assertEqual(len(bc_feeds), 5)
        for s in bc_feeds:
            self.assertAlmostEqual(s.x0, s.x1, places=5)
            self.assertAlmostEqual(s.y0, s.y1, places=5)
            self.assertAlmostEqual(math.hypot(s.x0 - 2.0, s.y0 - 1.5), 1.0, places=4)
            self.assertAlmostEqual(s.z1, -0.5, places=4)

        cav_segs = parse_gcode_segments(
            "G17 G90 G91.1\nG0 X0 Y0 Z0.5\n"
            "o<dp_cavity_rect> call [1.0] [0.75] [2.0] [1.5] [0.2] [-0.25] [0.1] [0.5]\n"
        )
        cav_feeds = [s for s in cav_segs if s.kind == "feed"]
        self.assertGreater(len(cav_feeds), 8)
        self.assertAlmostEqual(min(v for s in cav_feeds for v in (s.x0, s.x1)), 0.0, places=3)
        self.assertAlmostEqual(max(v for s in cav_feeds for v in (s.x0, s.x1)), 2.0, places=3)
        self.assertAlmostEqual(min(v for s in cav_feeds for v in (s.y0, s.y1)), 0.0, places=3)
        self.assertAlmostEqual(max(v for s in cav_feeds for v in (s.y0, s.y1)), 1.5, places=3)
        self.assertAlmostEqual(min(v for s in cav_feeds for v in (s.z0, s.z1)), -0.25, places=4)


class TestStopInTheMiddle(unittest.TestCase):
    def test_the_stand_in_machine_waits_at_an_m0_where_somebody_practises(self):
        text = "G20 G90 G54\nT1 M6\nS900 M3\nG0 X0 Y0 Z0.5\nG1 X0.02 F60\nM5\nG0 X0.05\n(MSG, MOVE IT)\nM0\nT2 M6\nS900 M3\nG0 X0.1\nG1 X0.12 F60\nM30\n"

        def until(be, cond, s=6.0):
            end = time.monotonic() + s
            while time.monotonic() < end:
                st = be.poll()
                if cond(st):
                    return st
                time.sleep(0.01)
            self.fail(f"{st.interp_state} at {st.pos_work}")

        for practises in (True, False):
            be = MockBackend()
            be.set_estop(False)
            be.machine_on(True)
            ok, msg = be.load_program_text(text, name="STOPS.ngc")
            self.assertTrue(ok, msg)
            be.ask_tools = practises
            self.assertTrue(be.cycle_start())
            if practises:
                until(be, lambda st: st.tool_change and st.tool_change_number == 1)
                be.cycle_start()
                st = until(be, lambda st: st.paused)
                self.assertAlmostEqual(st.pos_work[0], 0.05, places=4)
                self.assertEqual((st.raw_exec_line, st.spindle_dir), (7, "STOP"))         # (as LinuxCNC: the last move before it)
                time.sleep(0.1)
                self.assertTrue(be.poll().paused)
                be.cycle_start()
                until(be, lambda st: st.tool_change and st.tool_change_number == 2)
                be.cycle_start()
            st = until(be, lambda st: st.interp_state == "IDLE")
            self.assertAlmostEqual(st.pos_work[0], 0.12, places=4)


class TestWave1Fixes(unittest.TestCase):
    def test_status_dict_preserves_dry_run_and_progblock_seq(self):
        from console_core import _parse_dp_blocks, build_dp_program

        be = MockBackend()
        core = ConsoleCore(be)
        dp = "(SEQTEST)\n/N105(0)X1.0Y2.0Z0.5$\nN110(S)P1$\nN200(6)F105T1$\nEND\n"
        be.load_program_text(dp, name="SEQTEST.DP")
        core.sync_from_backend_program()
        info = be.program_info()
        # list[SourceRef] from translator populates _dp_source_map cleanly
        self.assertGreater(len(info["source_map"]), 0)

        # status_dict must NOT reset an active GRAPHICS dry-run
        core.press_key("MODE SELECT")
        core.press_key("G")
        self.assertTrue(core.cycle_start())
        self.assertTrue(core.gfx_sim_active)
        st_d = core.status_dict()
        self.assertEqual(st_d["mode"], "GRAPHICS")
        self.assertTrue(core.gfx_sim_active)

        # ProgBlock preserves N sequence numbers & leading '/', and (S) doesn't inject X/Z
        pname, blks = _parse_dp_blocks(dp)
        self.assertEqual(pname, "SEQTEST")
        self.assertEqual(blks[0].format(10), "/N105(0)X1.0Y2.0Z0.5$")
        self.assertEqual(blks[1].format(20), "N110(S)P1$")
        self.assertEqual(blks[2].format(30), "N200(6)F105T1$")
        # Round-trip (S) load succeeds without TranslationError
        ok, msg = be.load_program_text(build_dp_program(pname, [b.format((i + 1) * 10) for i, b in enumerate(blks)]), name="SEQ2.DP")
        self.assertTrue(ok, msg)


    def test_gcode_preview_g21_g53_g92_and_numeric_osub(self):
        from gcode_preview import load_program_segments, parse_gcode_segments

        # G21 metric coordinates normalized to inches (~0.984 in <= 1.0 in)
        g21_segs = parse_gcode_segments("G21 G90\nG0 Z25.4\nG1 X50.8 Y25.4 F200\n")
        self.assertEqual(len(g21_segs), 2)
        self.assertAlmostEqual(g21_segs[-1].x1, 2.0, places=3)
        self.assertAlmostEqual(g21_segs[-1].y1, 1.0, places=3)
        self.assertAlmostEqual(g21_segs[-1].z1, 1.0, places=3)

        # metric_part.dp & setup_rotate.dp both fit within machine inch envelope
        for fname in ("metric_part.dp", "setup_rotate.dp"):
            p = folders.ALL_PROGRAMS / fname
            segs, _ = load_program_segments(p, units="inch")
            xs = [v for s in segs for v in (s.x0, s.x1)]
            ys = [v for s in segs for v in (s.y0, s.y1)]
            self.assertLessEqual(max(abs(min(xs)), abs(max(xs))), 10.0, fname)
            self.assertLessEqual(max(abs(min(ys)), abs(max(ys))), 10.0, fname)

        # G92 + G53 + numeric O100 sub skipped cleanly
        segs_adv = parse_gcode_segments(
            "O100 sub\nG0 X99 Y99\nO100 endsub\n"
            "G90 G0 X0 Y0 Z0\n"
            "G92 X1 Y1\n"
            "G0 X2 Y2\n"
            "G92.1\n"
            "G53 G0 X0 Y0\n"
        )
        self.assertAlmostEqual(segs_adv[0].x1, 1.0, places=4)
        self.assertAlmostEqual(segs_adv[0].y1, 1.0, places=4)
        self.assertAlmostEqual(segs_adv[1].x1, 0.0, places=4)
        self.assertAlmostEqual(segs_adv[1].y1, 0.0, places=4)

        # Single-block resume in MockBackend steps one line instead of running free
        be = MockBackend()
        be.load_program_text("(S)\nN10(0)X1Y0Z0.5$\nN20(1)X2Y0F10$\nN30(9)M30$\nEND\n", name="STEP.DP")
        be.cycle_start(single_block=True)
        self.assertTrue(be.poll().paused)
        be.cycle_start(single_block=True)
        self.assertTrue(be.poll().paused)


class TestWave3PreviewAndNewPrograms(unittest.TestCase):
    def test_helical_turns_and_peck_pass_previews(self):
        from gcode_preview import _arc_segments, _preview_dp_subroutine, parse_gcode_segments

        segs3 = _arc_segments(1.0, 0.0, 0.0, 1.0, 0.0, -0.6, -1.0, 0.0, 0.0, 17, False, 1, turns=3)
        segs1 = _arc_segments(1.0, 0.0, 0.0, 1.0, 0.0, -0.6, -1.0, 0.0, 0.0, 17, False, 1, turns=1)
        self.assertGreater(len(segs3), len(segs1) * 2)
        self.assertAlmostEqual(segs3[-1].z1, -0.6, places=4)

        hel_gcode = "G20 G90 G91.1 G17\nG0 X1 Y0 Z0.1\nG3 X1 Y0 Z-0.5 I-1 J0 P3 F10\nM2\n"
        hel_segs = [s for s in parse_gcode_segments(hel_gcode) if s.kind == "feed"]
        self.assertGreater(len(hel_segs), 64)

        # dp_frame multi-pass peck (args[12] = peck = 0.2 from r1=0.1 to z=-0.5 -> 3 Z passes)
        f_args = [1.0, 1.0, 2.0, 1.0, 0.2, -0.5, 0.1, 0.5, 1.0, 0.0, 12.0, 6.0, 0.2]
        f_segs, _, _, f_z = _preview_dp_subroutine("dp_frame", f_args, 0.0, 0.0, 0.5, 10)
        z_cuts = sorted({round(s.z0, 4) for s in f_segs if s.kind == "feed" and abs(s.z0 - s.z1) < 1e-6})
        self.assertEqual(len(z_cuts), 3)
        self.assertAlmostEqual(f_z, 0.5, places=4)

        # dp_circle multi-pass peck (args[10] = peck = 0.25 from r1=0.1 to z=-0.4 -> 2 passes) + return to entry XY
        c_args = [3.0, 2.0, 1.0, -0.4, 0.1, 0.5, 1.0, 0.0, 12.0, 6.0, 0.25]
        c_segs, cx, cy, cz = _preview_dp_subroutine("dp_circle", c_args, 0.25, -0.5, 1.0, 20)
        c_cuts = sorted({round(s.z0, 4) for s in c_segs if s.kind == "feed" and abs(s.z0 - s.z1) < 1e-6})
        self.assertEqual(len(c_cuts), 2)
        self.assertAlmostEqual(cx, 0.25, places=4)
        self.assertAlmostEqual(cy, -0.5, places=4)
        self.assertAlmostEqual(cz, 0.5, places=4)
        self.assertAlmostEqual(c_segs[-1].x1, 0.25, places=4)
        self.assertAlmostEqual(c_segs[-1].y1, -0.5, places=4)


    def test_new_shop_floor_programs_load_and_fit_limits(self):
        from ai_bridge import compute_bbox_and_limits, read_axis_limits
        from lcnc_backend import MockBackend

        repo = folders.REPO
        limits = read_axis_limits(folders.REPO / "linuxcnc/practice-machine/practice-machine.ini")
        new_names = (
            "flange_manifold.dp",
            "bearing_housing.dp",
            "rotary_spider_hub.dp",
            "dual_vise_fixture.dp",
            "mold_cavity_plate.dp",
            "metric_din_bracket.dp",
            "setup_step_block.dp",
            "cam_lobe_plate.dp",
            "manifold_cover_4wcs.dp",
            "helix_thread_boss.dp",
            "eia_valve_body.dp",
            "stepped_boss_repeat_z.dp",
            "mirrored_die_quadrants.dp",
            "metric_eia_sensor_housing.dp",
            "pocket_grid_manifold.dp",
            "eia_g80_combined_block.dp",
            "rotated_plane_fixture.dp",
        )
        backend = MockBackend()
        try:
            for name in new_names:
                p = folders.ALL_PROGRAMS / name
                ok, msg = backend.load_program_file(p)
                self.assertTrue(ok, f"{name}: {msg}")
                info = backend.program_info()
                segs = info["segments"]
                self.assertGreater(len(segs), 20, name)
                _bb, within_lim, warns = compute_bbox_and_limits(
                    segs, limits, g5x_offset=(0.0, 0.0, 0.0), gcode_text=info["gcode"]
                )
                self.assertTrue(within_lim, f"{name}: {warns}")
                self.assertEqual(warns, [], f"{name}: {warns}")
                if name == "metric_din_bracket.dp":
                    self.assertGreaterEqual(_bb["x"][0], -1.5)
                    self.assertLessEqual(_bb["x"][1], 6.0)
                    self.assertGreaterEqual(_bb["y"][0], -1.5)
                    self.assertLessEqual(_bb["y"][1], 4.5)
        finally:
            backend.close()

    def test_sidecar_args_retract_peck_and_no_xyz_full_circle(self):
        import tempfile
        from gcode_preview import _preview_dp_subroutine, parse_dp_sidecar_args, parse_gcode_segments

        with tempfile.TemporaryDirectory() as tmpdir:
            dp = Path(tmpdir) / "custom.dp"
            dp.with_suffix(".args").write_text("--units=mm --offset=E13=+2.5,-1.25\n", encoding="utf-8")
            u, offs = parse_dp_sidecar_args(dp)
            self.assertEqual(u, "mm")
            self.assertEqual(offs[13], (2.5, -1.25, 0.0))

        # Vertical retract before XY rapid when z0 < z_clr
        c_args = [3.0, 2.0, 1.0, -0.2, 0.1, 0.5]
        segs_ret, _, _, _ = _preview_dp_subroutine("dp_circle", c_args, 0.0, 0.0, -0.3, 10)
        self.assertEqual((segs_ret[0].x0, segs_ret[0].y0, segs_ret[0].z0), (0.0, 0.0, -0.3))
        self.assertEqual((segs_ret[0].x1, segs_ret[0].y1, segs_ret[0].z1), (0.0, 0.0, 0.5))

        # Peck pass float rounding guard: r1=0.1, fz=-0.2, peck=0.1 -> exactly 3 passes (not 4)
        f_args = [1.0, 1.0, 2.0, 1.0, 0.0, -0.2, 0.1, 0.5, 1.0, 0.0, 10.0, 5.0, 0.1]
        f_segs, _, _, _ = _preview_dp_subroutine("dp_frame", f_args, 0.0, 0.0, 0.5, 15)
        z_cuts = sorted({round(s.z0, 4) for s in f_segs if s.kind == "feed" and abs(s.z0 - s.z1) < 1e-6})
        self.assertEqual(len(z_cuts), 3)

        # Full-circle G3 without explicit X/Y/Z words
        fc_segs = [s for s in parse_gcode_segments("G20 G90 G91.1 G17\nG0 X1 Y0 Z0\nG3 I-1 J0 F10\nM2\n") if s.kind == "feed"]
        self.assertGreaterEqual(len(fc_segs), 12)


    def test_ball_cavity_previews_follow_the_subroutines(self):
        # The preview of dp_cavity_toroid / dp_cavity_hemi is what the subroutines cut: the ball
        # stays inside the cavity (no ramp out through the wall), in levels of at most dz.
        import math

        from gcode_preview import _preview_dp_subroutine

        def feed_points(segs):
            for s in segs:
                if s.kind == "feed":
                    for t in (0.0, 0.25, 0.5, 0.75, 1.0):
                        yield (s.x0 + (s.x1 - s.x0) * t, s.y0 + (s.y1 - s.y0) * t, s.z0 + (s.z1 - s.z0) * t)

        # the bearing seal groove: R0.9 ring, D0.14 channel, 1/4 in ball, K0.04 steps
        cx, cy, ztop, rmaj, rmin, tr = 2.5, 2.0, 0.0, 0.9, 0.14, 0.125
        segs, ex, ey, ez = _preview_dp_subroutine(
            "dp_cavity_toroid", [cx, cy, ztop, rmaj, rmin, 0.04, 12.0, 0.5], 2.5, 2.0, 0.5, 52, tool_dia=0.25)
        self.assertEqual((round(ex, 6), round(ey, 6), round(ez, 6)), (3.4, 2.0, 0.5))
        for x, y, z in feed_points(segs):
            off = abs(math.hypot(x - cx, y - cy) - rmaj)
            hgt = z + tr - ztop
            dist = math.hypot(off, hgt) - (rmin - tr) if hgt <= 0 else (
                off + math.sqrt(max(tr * tr - hgt * hgt, 0.0)) - rmin if hgt < tr else -1.0)
            self.assertLessEqual(dist, 1e-3, (x, y, z))
        plunges = sorted({round(s.z1, 4) for s in segs if s.kind == "feed" and s.z1 < s.z0 - 1e-6})
        self.assertEqual(plunges, [-0.14, -0.105, -0.07, -0.035])

        # a hemisphere, conventional (dir 1 = CW): inside the sphere, levels of at most dz
        cx, cy, ztop, rad, tr = -2.0, 1.0, 0.0, 0.8, 0.25
        segs, ex, ey, ez = _preview_dp_subroutine(
            "dp_cavity_hemi", [cx, cy, ztop, rad, 0.15, 10.0, 0.5, 1.0], 0.0, 0.0, 1.0, 20, tool_dia=0.5)
        self.assertEqual((round(ex, 6), round(ey, 6), round(ez, 6)), (-2.0, 1.0, 0.5))
        for x, y, z in feed_points(segs):
            rho, hgt = math.hypot(x - cx, y - cy), z + tr - ztop
            dist = math.hypot(rho, hgt) - (rad - tr) if hgt <= 0 else (
                rho + math.sqrt(max(tr * tr - hgt * hgt, 0.0)) - rad if hgt < tr else -1.0)
            self.assertLessEqual(dist, 1e-3, (x, y, z))
        self.assertEqual(len({round(s.z1, 4) for s in segs if s.kind == "feed" and s.z1 < s.z0 - 1e-6}), 6)
        ring = [s for s in segs if s.kind == "feed" and abs(s.z0 - s.z1) < 1e-9
                and abs(math.hypot(s.x0 - cx, s.y0 - cy) - math.hypot(s.x1 - cx, s.y1 - cy)) < 1e-6
                and math.hypot(s.x0 - cx, s.y0 - cy) > 1e-3]
        first = ring[0]
        turn = (first.x0 - cx) * (first.y1 - cy) - (first.y0 - cy) * (first.x1 - cx)
        self.assertLess(turn, 0.0)   # clockwise

        # a channel no wider than the ball: the subroutine aborts, the preview draws nothing
        segs, ex, ey, ez = _preview_dp_subroutine(
            "dp_cavity_toroid", [0.0, 0.0, 0.0, 1.0, 0.125, 0.05, 10.0, 0.5], 0.0, 0.0, 1.0, 22, tool_dia=0.25)
        self.assertEqual((segs, ex, ey, ez), ([], 0.0, 0.0, 1.0))

    def test_wave7_gcode_preview_fidelity(self):
        from gcode_preview import _eval_ngc_arg, _preview_dp_subroutine, parse_gcode_segments

        # 1. dp_frame & dp_circle pockets (type=3) generate multiple concentric stepover loops
        pf_args = [2.0, 2.0, 4.0, 3.0, 0.25, -0.3, 0.1, 0.5, 3.0, 0.0, 12.0, 6.0, 0.0, 0.0, 0.0, 0.25]
        pf_segs, _, _, _ = _preview_dp_subroutine("dp_frame", pf_args, 0.0, 0.0, 0.5, 10)
        pf_feeds = [s for s in pf_segs if s.kind == "feed" and abs(s.z0 - s.z1) < 1e-6]
        self.assertGreater(len(pf_feeds), 16)

        pc_args = [3.0, 3.0, 3.0, -0.3, 0.1, 0.5, 3.0, 0.0, 12.0, 6.0, 0.0, 0.0, 0.0, 0.25]
        pc_segs, _, _, _ = _preview_dp_subroutine("dp_circle", pc_args, 0.0, 0.0, 0.5, 12)
        pc_feeds = [s for s in pc_segs if s.kind == "feed" and abs(s.z0 - s.z1) < 1e-6]
        self.assertGreater(len(pc_feeds), 60)

        # 2. dp_hole cyc=0 emits rapid positioning only (no feed plunge)
        h_segs, _, _, _ = _preview_dp_subroutine("dp_hole", [1.5, 2.5, -0.5, 0.1, 0.5, 0.0], 0.0, 0.0, 0.5, 14)
        self.assertEqual([s for s in h_segs if s.kind == "feed"], [])

        # 3. dp_cavity_toroid returns cleanly to (cx + rmaj, cy, r2)
        t_segs, tx, ty, tz = _preview_dp_subroutine("dp_cavity_toroid", [2.0, 2.0, 0.0, 1.0, 0.25, 0.05, 10.0, 0.5], 0.0, 0.0, 0.5, 16)
        self.assertAlmostEqual(tx, 3.0, places=4)
        self.assertAlmostEqual(ty, 2.0, places=4)
        self.assertAlmostEqual(tz, 0.5, places=4)
        self.assertGreater(len(t_segs), 20)

        # 4. dp_probe mode 4 retract starts from pz - abs(dist)
        pr_segs, _, _, _ = _preview_dp_subroutine("dp_probe", [4.0, 1.0, 1.0, -0.2, 0.4, 5.0, 0.1, 0.5], 0.0, 0.0, 0.5, 18)
        retract_seg = pr_segs[-1]
        self.assertEqual(retract_seg.kind, "rapid")
        self.assertAlmostEqual(retract_seg.z0, -0.6, places=4)
        self.assertAlmostEqual(retract_seg.z1, 0.5, places=4)

        # 5. Raw G-code G81/G80, G52 local offset, G10 L2 P0, and G21 metric #5410
        raw_segs = parse_gcode_segments(
            "G20 G90 G54\nG10 L2 P0 X1.0\nG52 Y0.5\n"
            "G0 X0.0 Y0.0 Z1.0\nG81 X1.0 Y1.0 Z-0.4 R0.1 F8\nX2.0 Y1.0\nG80 G0 Z1.0\nM2\n"
        )
        feeds = [s for s in raw_segs if s.kind == "feed"]
        self.assertEqual(len(feeds), 2)
        self.assertAlmostEqual(feeds[0].x0, 2.0, places=4)  # 1.0 (G54 via P0) + 1.0 (hole X)
        self.assertAlmostEqual(feeds[0].y0, 1.5, places=4)  # 0.5 (G52 Y) + 1.0 (hole Y)
        self.assertAlmostEqual(feeds[0].z1, -0.4, places=4)
        self.assertGreater(_eval_ngc_arg("#5410-0.254", tool_dia=0.25 * 25.4), 5.0)


    def test_single_t_code_assigns_h_and_d_defaults(self):
        import tempfile
        from pathlib import Path
        import console_core
        import lcnc_backend

        with tempfile.TemporaryDirectory() as td:
            td_p = Path(td)
            tpath = td_p / "tool.tbl"
            tpath.write_text("T1 P1 D0.2500 Z-1.2500 ;EM1\nT2 P2 D0.5000 Z-2.5000 ;EM2\n", encoding="utf-8")
            ini = td_p / "sim.ini"
            ini.write_text(f"[EMCIO]\nTOOL_TABLE = {tpath}\n", encoding="utf-8")
            be = lcnc_backend.MockBackend(ini_path=ini, program_dir=td_p)
            try:
                with be._lock:
                    be._state.estop = False
                    be._state.machine_on = True
                core = console_core.ConsoleCore(be)
                core._set_mode("TOOLS")
                core.tool_subview = "H"
                core.tool_cursor = 1
                core.press_key("SOFT 1")
                st = be.poll()
                self.assertEqual(st.tool_in_spindle, 2)
                self.assertAlmostEqual(st.tool_offset[2], -2.5, places=4)
                self.assertAlmostEqual(st.pos_work[2], 2.5, places=4)
                self.assertEqual(be._mdi_history[-1], "T2 M6 G43 H2")

                core.press_key("SOFT 6")
                st_clr = be.poll()
                self.assertAlmostEqual(st_clr.tool_offset[2], 0.0, places=4)
                self.assertAlmostEqual(st_clr.pos_work[2], 0.0, places=4)
            finally:
                be.close()


    def test_block_index_to_dp_line_and_preview_dp_text(self):
        import tempfile
        import console_core
        import lcnc_backend

        sample = (
            "%\n"
            "(SAMPLE)\n"
            "\n"
            "N1(9) M00$\n"
            "N2(9) E1T1S2000M3$\n"
            "N3(0) G0X0Y0Z.5$\n"
            "N4(1) Z-.2F10$\n"
            "N5(4) X2Y2Z-.2W.1R.25D1C1G7K.1F20V10L.002/$\n"
            "N6(9) M5$\n"
            "END\n"
        )
        raw_lines = sample.splitlines()
        disp_lines = [ln.rstrip() for ln in raw_lines if ln.strip()]
        for bidx in range(6):
            rline = console_core.block_index_to_dp_line(raw_lines, bidx)
            self.assertGreater(rline, 0)
            self.assertEqual(console_core.dp_line_to_block_index(raw_lines, rline), bidx)
            dline = console_core.block_index_to_dp_line(disp_lines, bidx)
            self.assertGreater(dline, 0)
            self.assertEqual(console_core.dp_line_to_block_index(disp_lines, dline), bidx)
        self.assertEqual(console_core.block_index_to_dp_line(disp_lines, 99), 0)

        with tempfile.TemporaryDirectory() as td:
            be = lcnc_backend.MockBackend(program_dir=Path(td))
            try:
                pver0 = be.program_version()
                res_ok = lcnc_backend.preview_dp_text(sample, name="SAMPLE.DP", units="inch")
                self.assertTrue(res_ok["ok"], res_ok.get("error"))
                self.assertEqual(be.program_version(), pver0)
                self.assertEqual(be.poll().errors, [])
                self.assertGreater(len(res_ok["segments"]), 0)
                self.assertGreater(len(res_ok["source_map"]), 0)
                # Motion block N5 (idx 4) maps to at least one segment line
                dp_ln_pocket = console_core.block_index_to_dp_line(res_ok["lines"], 4)
                ngc_lns = {k for k, v in res_ok["source_map"].items() if v == dp_ln_pocket}
                seg_lns = {s.line for s in res_ok["segments"]}
                self.assertTrue(bool(ngc_lns & seg_lns), f"expected pocket segments in {seg_lns}")

                res_bad = lcnc_backend.preview_dp_text("(BAD)\nN1(Z)BAD$\nEND\n", name="BAD.DP")
                self.assertFalse(res_bad["ok"])
                self.assertTrue(res_bad["error"])
                self.assertEqual(be.poll().errors, [])
                self.assertEqual(be.program_version(), pver0)
            finally:
                be.close()


    def test_tool_radius_inset_preview_and_subroutine_exec_line_pinning(self):
        from gcode_preview import parse_gcode_segments
        import lcnc_backend

        # 1. T15 (D=1.0") facing pocket 3.1x3.1 at center (1, 1) -> tool center X/Y in [-0.05, 2.05] & 2 rings (stepover 0.85")
        gcode = (
            "G17 G20 G90 G91.1\n"
            "T15 M6 G43 H15\n"
            "G0 X-0.55 Y-0.55 Z0.1\n"
            "o<dp_frame> call [1] [1] [3.1] [3.1] [0.52] [-0.1] [0.1] [0.1] [3] [0] [8.5] [4] [0.25] [0] [0] [#5410-0.15] [0] [0]\n"
            "T5 M6 G43 H5\n"
            "o<dp_circle> call [1] [1] [2.0] [-0.2] [0.1] [0.1] [3] [0] [10] [5] [0.1] [0] [0] [#5410-0.01] [0]\n"
            "M30\n"
        )
        segs = parse_gcode_segments(gcode, tool_diameters={15: 1.0, 5: 0.375})
        frame_feeds = [s for s in segs if s.line == 4 and s.kind == "feed" and abs(s.z0 + 0.1) < 1e-4 and abs(s.z1 + 0.1) < 1e-4]
        f_xs = [v for s in frame_feeds for v in (s.x0, s.x1)]
        f_ys = [v for s in frame_feeds for v in (s.y0, s.y1)]
        self.assertAlmostEqual(min(f_xs), -0.05, places=3)
        self.assertAlmostEqual(max(f_xs), 2.05, places=3)
        self.assertAlmostEqual(min(f_ys), -0.05, places=3)
        self.assertAlmostEqual(max(f_ys), 2.05, places=3)
        self.assertGreater(len(frame_feeds), 8)

        cir_feeds = [s for s in segs if s.line == 6 and s.kind == "feed" and abs(s.z0 + 0.2) < 1e-4]
        c_ys = [v for s in cir_feeds for v in (s.y0, s.y1)]
        # Circle dia=2.0 (r=1.0) inset by T5 radius 0.1875 -> 6 o'clock min Y = 1.0 - 0.8125 = 0.1875
        self.assertAlmostEqual(min(c_ys), 0.1875, places=3)

        # 2. Subroutine line pinning keeps AUTO MODE on o<dp_frame> call (line 4) instead of linuxcnc/subroutines/dp_frame.ngc line 318
        sub_calls = [4, 6]
        eff1, last1 = lcnc_backend.resolve_main_exec_line(3, call_level=0, ngc_line_count=7, last_main_line=0, sub_call_lines=sub_calls)
        self.assertEqual((eff1, last1), (3, 3))
        eff2, last2 = lcnc_backend.resolve_main_exec_line(318, call_level=1, ngc_line_count=7, last_main_line=last1, sub_call_lines=sub_calls)
        self.assertEqual((eff2, last2), (4, 4))
        eff3, last3 = lcnc_backend.resolve_main_exec_line(140, call_level=1, ngc_line_count=7, last_main_line=last2, sub_call_lines=sub_calls)
        self.assertEqual((eff3, last3), (4, 4))
        # an approach of several lines (if / else) before the call: line 215 of the cycle's file is the call on 25
        self.assertEqual(lcnc_backend.resolve_main_exec_line(215, call_level=0, ngc_line_count=62, last_main_line=18, sub_call_lines=[25, 39]), (25, 25))
        self.assertEqual(lcnc_backend.resolve_main_exec_line(215, call_level=0, ngc_line_count=62, last_main_line=28, sub_call_lines=[25, 39]), (39, 39))
        eff4, last4 = lcnc_backend.resolve_main_exec_line(5, call_level=0, ngc_line_count=7, last_main_line=last3, sub_call_lines=sub_calls)
        self.assertEqual((eff4, last4), (5, 5))

    def test_preview_arcs_keep_their_centre(self):
        import math
        from gcode_preview import _arc_segments, _offset_segs, parse_gcode_segments

        # each chord of an XY arc carries the arc (centre, radius) for the exact solid view
        segs = parse_gcode_segments("G17 G20 G90\nG0 X1 Y0 Z0.1\nG1 Z-0.1 F10\nG3 X-1 Y0 I-1 J0\nM30\n")
        arcs = [s for s in segs if getattr(s, "arc_c", None) is not None]
        self.assertGreater(len(arcs), 10)
        for s in arcs:
            self.assertAlmostEqual(s.arc_c[0], 0.0, places=9)
            self.assertAlmostEqual(s.arc_r, 1.0, places=9)
            self.assertAlmostEqual(math.hypot(s.x1, s.y1), 1.0, places=9)
        # moved and scaled with its chord (work offsets, metric programs)
        moved = _offset_segs(_arc_segments(10, 0, 0, -10, 0, 0, -10, 0, 0, 17, False, 5), 1.0, 2.0, 0.0, scale=1 / 25.4)
        self.assertAlmostEqual(moved[0].arc_c[0], 1.0, places=9)
        self.assertAlmostEqual(moved[0].arc_c[1], 2.0, places=9)
        self.assertAlmostEqual(moved[0].arc_r, 10 / 25.4, places=9)
        # arcs in the other planes stay chords
        self.assertIsNone(getattr(_arc_segments(0, 0, 1, 0, 0, -1, 0, 0, -1, 18, False, 5)[0], "arc_c", None))

    def test_dry_run_timeline_and_seek(self):
        import console_core
        import lcnc_backend

        be = lcnc_backend.MockBackend()
        try:
            core = console_core.ConsoleCore(be)
            be.load_program_text(
                "(SEEKTEST)\nN1(9)M00\nN2(0)X0Y0Z0.1G0\nN3(1)Z-0.2F10\nN4(1)X8Y0F10\nN5(9)M30\nEND\n",
                name="SEEKTEST.DP",
            )
            core._set_mode("GRAPHICS")
            at, total = core.dry_run_timeline()
            self.assertEqual(at, 0.0)
            # the 0.3 plunge and the 8 in cut at F10 alone take 49.8 s
            self.assertGreater(total, 49.0)
            # TIME bar half way: held in the long X cut, about half way along it, run id bumped
            run0 = core.gfx_sim_run_id
            self.assertTrue(core.seek_dry_run(0.5))
            self.assertTrue(core.gfx_sim_active)
            self.assertTrue(core.gfx_sim_paused)
            self.assertEqual(core.gfx_sim_run_id, run0 + 1)
            at, total2 = core.dry_run_timeline()
            self.assertAlmostEqual(at / total2, 0.5, places=3)
            self.assertGreater(core.gfx_sim_pos[0], 3.0)
            self.assertLess(core.gfx_sim_pos[0], 5.0)
            # CYCLE START goes on from there
            core.start_dry_run(notify=False)
            core.step_dry_run(dt_override=1.0)
            at2, _ = core.dry_run_timeline()
            self.assertGreater(at2, at)
            # and back to the start
            self.assertTrue(core.seek_dry_run(0.0))
            self.assertEqual(core.dry_run_timeline()[0], 0.0)
        finally:
            be.close()

    def test_dry_run_1000pct_speed_and_dp_frame_lower_left_stepover(self):
        import console_core
        from gcode_preview import parse_gcode_segments
        import lcnc_backend

        # 1. Dry-run speed override supports 0..1000% (10x faster) without touching backend CNC override
        be = lcnc_backend.MockBackend()
        try:
            core = console_core.ConsoleCore(be)
            self.assertEqual(core.set_dry_run_speed_pct(1500), 1500)
            self.assertEqual(core.set_dry_run_speed_pct(20000), 10000)
            self.assertEqual(core.set_dry_run_speed_pct(0.1), 0.1)
            self.assertEqual(core.set_dry_run_speed_pct(-20), 0)
            self.assertEqual(core.set_dry_run_speed_pct(1000), 1000)
            self.assertEqual(be.poll().feed_override, 100)
            be.load_program_text(
                "(SPDTEST)\nN1(9)M00\nN2(0)X0Y0Z0.1G0\nN3(1)Z-0.2F10\nN4(1)X8Y0F10\nN5(9)M30\nEND\n",
                name="SPDTEST.DP",
            )
            core._set_mode("GRAPHICS")
            core.set_dry_run_speed_pct(100)
            core.start_dry_run(notify=False)
            core.step_dry_run(dt_override=3.0)
            pos_100 = core.gfx_sim_pos
            # 100 % is real time: the 0.3 in plunge at F10 takes 1.8 s, then X runs at F10
            # (1/6 in/s), so after 3 s it is about 0.2 in along
            self.assertGreater(pos_100[0], 0.1)
            self.assertLess(pos_100[0], 0.25)

            core.set_dry_run_speed_pct(1000)
            core.start_dry_run(notify=False)
            core.step_dry_run(dt_override=3.0)
            pos_1000 = core.gfx_sim_pos
            self.assertGreater(pos_1000[0] - pos_100[0], 2.0)
        finally:
            be.close()

        # 2. dp_frame G7 pocket plunges at center (2.0, 1.5), cuts center spine, spirals via lower-left corner, returns to entry
        gcode = (
            "G17 G20 G90 G91.1\n"
            "T3 M6 G43 H3\n"
            "G0 X0.5 Y0.5 Z0.1\n"
            "o<dp_frame> call [2.0] [1.5] [3.0] [2.0] [0.25] [-0.2] [0.1] [0.5] [3] [0] [10] [5] [0.2] [0] [0] [0.3] [0] [0]\n"
            "M30\n"
        )
        segs = parse_gcode_segments(gcode, tool_diameters={3: 0.5})
        plunges = [
            s for s in segs
            if s.line == 4 and s.kind == "feed" and abs(s.x1 - s.x0) < 1e-5 and abs(s.y1 - s.y0) < 1e-5 and s.z1 < s.z0
        ]
        self.assertTrue(plunges, "Expected vertical plunge into dp_frame pocket")
        self.assertAlmostEqual(plunges[0].x0, 2.0, places=4)
        self.assertAlmostEqual(plunges[0].y0, 1.5, places=4)
        # First horizontal move after plunge cuts center spine along Y=1.5
        cut_segs = [s for s in segs if s.line == 4 and s.kind == "feed" and abs(s.z0 + 0.2) < 1e-4 and abs(s.z1 + 0.2) < 1e-4]
        self.assertGreater(cut_segs[0].x1, 2.0)
        self.assertAlmostEqual(cut_segs[0].y1, 1.5, places=4)
        # Return move goes back to entry XY (0.5, 0.5)
        self.assertAlmostEqual(segs[-1].x1, 0.5, places=4)
        self.assertAlmostEqual(segs[-1].y1, 0.5, places=4)

        # 3. dp_circle G7 pocket plunges at center and steps along 6 o'clock (-Y)
        c_gcode = (
            "G17 G20 G90 G91.1\n"
            "T3 M6 G43 H3\n"
            "G0 X0.5 Y0.5 Z0.1\n"
            "o<dp_circle> call [2.0] [2.0] [1.6] [-0.2] [0.1] [0.5] [3] [0] [10] [5] [0] [0] [0] [0.25] [0]\n"
            "M30\n"
        )
        c_segs = parse_gcode_segments(c_gcode, tool_diameters={3: 0.5})
        c_cut_lines = [
            s for s in c_segs
            if s.line == 4 and s.kind == "feed" and abs(s.z0 + 0.2) < 1e-4 and abs(s.z1 + 0.2) < 1e-4
            and abs(s.x0 - 2.0) < 1e-4 and abs(s.x1 - 2.0) < 1e-4 and s.y1 < s.y0
        ]
        self.assertGreaterEqual(len(c_cut_lines), 2, "Expected -Y (6 o'clock) radial stepovers")

    def test_dp_cavity_swept_preview_and_modal_setup_defaults(self):
        import console_core
        from gcode_preview import _preview_dp_subroutine

        # 1. dp_cavity_swept concave (G8) & convex (G9) previews
        sw_segs, sx, sy, sz = _preview_dp_subroutine(
            "dp_cavity_swept",
            [-3.0, -2.0, -0.1, 0.5, 0.5, 1.0, 0.25, 0.0, 180.0, 0.0, 0.0, 0.0, 0.0, 8.0, 60.0, 0.0],
            -3.0, -2.0, -0.1, 10, default_step=0.20, tool_dia=0.0,
        )
        self.assertAlmostEqual((sx, sy, sz), (-3.0, -1.0, -0.1), places=4)
        min_z = min(min(s.z0, s.z1) for s in sw_segs if s.kind == "feed")
        self.assertAlmostEqual(min_z, -0.7, places=4)

        cv_segs, cx, cy, cz = _preview_dp_subroutine(
            "dp_cavity_swept",
            [0.0, 0.0, 0.2, 0.5, 0.5, 0.8, 0.4, 0.0, 180.0, 0.1, 0.1, 0.05, 0.05, 9.0, 40.0, 0.0],
            0.0, 0.0, 0.2, 12, default_step=0.20, tool_dia=0.25,
        )
        self.assertAlmostEqual((cx, cy, cz), (0.0, 0.8, 0.2), places=4)
        arch_zs = [max(s.z0, s.z1) for s in cv_segs if s.kind == "feed" and s.z0 < 0.199 and s.z1 < 0.199]
        self.assertTrue(arch_zs and max(arch_zs) <= 0.1001 and max(arch_zs) >= 0.099)

        # 2. Modal (S) Set Up defaults persist across sequential (S) blocks
        b1 = console_core.ProgBlock("S", {"A": "-1.0", "B": "-1.0", "I": "1"}, seq="1")
        b2 = console_core.ProgBlock("S", {"A": "-0.5"}, seq="2")
        defs = console_core.effective_field_defaults([b1, b2], 1)
        self.assertEqual(defs.get("B"), "-1.0")
        self.assertEqual(defs.get("I"), "1")
        self.assertEqual(defs.get("X"), "1")
        self.assertNotIn("A", defs)

    def test_extended_cycles_preview_and_catalog_programs(self):
        import os
        import console_core
        from gcode_preview import parse_gcode_segments
        from dp_to_gcode import translate, Options

        self.assertIn("X", console_core.AUTH_EVENT_BY_ID)
        prog_dir = str(folders.DEFAULT_PROGRAMS)
        names = (
            "oval_ball_bowl.dp",
            "stadium_half_round_trough.dp",
            "spherical_dish_and_dome.dp",
            "tapered_cone_bore.dp",
            "slots_and_trochoid.dp",
            "ellipse_and_hex_pocket.dp",
            "keyway_shaft_seat.dp",
            "face_and_boss_islands.dp",
            "helical_bore_and_thread.dp",
            "hole_line_and_grid.dp",
            "chamfer_and_countersink.dp",
            "tslot_fixture_plate.dp",
        )
        for fn in names:
            with open(os.path.join(str(folders.DEFAULT_PROGRAMS), fn), encoding="utf-8") as f:
                text = f.read()
            res = translate(text, Options(units="inch"))
            self.assertTrue(res.ok, f"{fn}: {res.errors}")
            segs = parse_gcode_segments(res.gcode, tool_diameters={3: 0.25, 7: 0.5})
            feed_segs = [s for s in segs if s.kind == "feed"]
            self.assertGreater(len(feed_segs), 5, f"{fn}: too few feed segments ({len(feed_segs)})")


class TestConvoMillMdiAndNoGtkVoice(unittest.TestCase):
    def test_translate_mdi_dp_block_spellings_seeding_and_passthrough(self):
        import lcnc_backend

        # Extended cycles in all accepted spellings, seeded with pos_work, tool, feed
        for cmd in (
            "(X5) Z-0.25",
            "(X)G5 Z-0.25",
            "(X) G5 Z-0.25",
            "X G5 Z-0.25",
            "/ N10 (X5) Z-0.25$",
        ):
            lines, err = lcnc_backend.translate_mdi_dp_block(
                cmd, units="inch", pos_work=(2.0, 1.0, 0.5), tool=3, feed=15.0
            )
            self.assertEqual(err, "", f"{cmd}: {err}")
            self.assertEqual(lines[0], "G90 G17 G91.1")
            self.assertTrue(lines[1].startswith("o<dp_slot> call [2] [1] "), f"{cmd}: {lines}")
            self.assertIn(" [15] ", lines[1])
            joined = "\n".join(lines)
            for forbidden in ("M30", "G28", "T0", "(X5)"):
                self.assertNotIn(forbidden, joined)

        lines_w, err_w = lcnc_backend.translate_mdi_dp_block(
            "X5 X2 Y1 Z-0.25 W2 L0.5", units="inch", pos_work=(0.0, 0.0, 0.5), tool=3, feed=18.0
        )
        self.assertEqual(err_w, "")
        self.assertEqual(lines_w[0], "G90 G17 G91.1")
        self.assertTrue(lines_w[1].startswith("o<dp_slot> call [2] [1] [0.5] "), lines_w)

        # Classic built-in events: (3), 3, (4), 4, (5), 5, C, S, E, (9)T#, (0)
        classic_cases = [
            ("(3) X2 Y1.5 R0.25 Z-0.25 W0.1 C1 D1 G7 K0.1 F15", "o<dp_frame> call "),
            ("3 X2 Y1.5 R0.25 Z-0.25 W0.1 C1 D1 G7 K0.1 F15", "o<dp_frame> call "),
            ("(4) X1 Y1 R0.75 Z-0.25 W0.1 C1 D1 G7 K0.1 F16", "o<dp_circle> call "),
            ("4 X1 Y1 R0.75 Z-0.25 W0.1 C1 D1 G7 K0.1 F16", "o<dp_circle> call "),
            ("(5) R1.5 A0 H6 G3 Z-0.4 W0.1 K0.1 F8", "o<dp_bolt_circle> call [2] [1] "),
            ("5 R1.5 A0 H6 G3 Z-0.4 W0.1 K0.1 F8", "o<dp_bolt_circle> call [2] [1] "),
            ("C G8 R0.6 D0.4 L2 I0.2 F20", "o<dp_cavity_swept> call [2] [1] "),
            ("N10 (0) X3$", "G0 X3"),
            ("0 X1 Y2", "G0 X1 Y2"),
            ("E G0 X1", "G0 X1"),
            ("(9) T3", "T3 M6 G43 H3"),
            ("9 T5", "T5 M6 G43 H5"),
        ]
        for cmd, expected_sub in classic_cases:
            lines, err = lcnc_backend.translate_mdi_dp_block(
                cmd, units="inch", pos_work=(2.0, 1.0, 0.5), tool=3, feed=15.0
            )
            self.assertEqual(err, "", f"{cmd}: {err}")
            self.assertTrue(any(expected_sub in ln for ln in lines), f"{cmd} -> {lines}")

        self.assertEqual(lcnc_backend.translate_mdi_dp_block("S P1", units="inch"), (["G21"], ""))
        self.assertEqual(lcnc_backend.translate_mdi_dp_block("S P0", units="mm"), (["G20"], ""))
        # Explicit R repeat event normalizes as DP and surfaces translator error when target missing
        lines_r, err_r = lcnc_backend.translate_mdi_dp_block("R S10 E20 P2")
        self.assertEqual(lines_r, [])
        self.assertTrue(bool(err_r))

        # Standard RS274NGC G-code passes through unchanged
        for gc in ("G0 X1 Y1", "M3 S1200", "S1200 M3", "G91 G0 Z-0.1", "T3 M6 G43 H3", "X1 Y1", "X5"):
            norm, kind = lcnc_backend.normalize_mdi_dp_block(gc)
            self.assertEqual(kind, "gcode", gc)
            self.assertEqual(norm, gc)
            lines, err = lcnc_backend.translate_mdi_dp_block(gc, units="inch", pos_work=(2.0, 1.0, 0.5), tool=3, feed=15.0)
            self.assertEqual(err, "")
            self.assertEqual(lines, [gc])

    def test_mock_and_linuxcnc_backend_run_mdi_dp_translation(self):
        import collections
        import types
        from unittest import mock
        import lcnc_backend

        be = lcnc_backend.MockBackend()
        try:
            be.home_all()
            self.assertTrue(be.run_mdi("G0 X2 Y1 Z0.5")[0])
            self.assertTrue(be.run_mdi("(9) T3$")[0])
            for cmd in (
                "(X5) Z-0.25",
                "X5 X2 Y1 Z-0.25 W2 L0.5",
                "(X)G5 Z-0.2",
                "(3) X2 Y1.5 R0.25 Z-0.25 W0.1 C1 D1 G7 K0.1 F15",
                "(4) X1 Y1 R0.75 Z-0.25 W0.1 C1 D1 G7 K0.1 F16",
                "G0 X1",
            ):
                ok, msg = be.run_mdi(cmd)
                self.assertTrue(ok, f"{cmd}: {msg}")
            self.assertAlmostEqual(be.poll().pos_work[0], 1.0, places=3)
            self.assertTrue(any(h.startswith("o<dp_slot> call ") for h in be._mdi_history))
            self.assertTrue(any(h.startswith("o<dp_frame> call ") for h in be._mdi_history))
            self.assertTrue(any(h.startswith("o<dp_circle> call ") for h in be._mdi_history))
        finally:
            be.close()

        mdi_calls = []
        wait_calls = []
        fake_lc = types.SimpleNamespace(MODE_MDI=3, STATE_ESTOP_RESET=2, STATE_ON=4, NML_ERROR=1, OPERATOR_ERROR=2)
        be_l = object.__new__(lcnc_backend.LinuxCNCBackend)
        be_l._lock = lcnc_backend.threading.RLock()
        be_l._stat_lock = lcnc_backend.threading.RLock()
        be_l._err_lock = lcnc_backend.threading.RLock()
        be_l._errors = collections.deque(maxlen=16)
        be_l._loaded_extra_offsets = None
        be_l.ini_path = None
        be_l.stat = types.SimpleNamespace(
            poll=lambda: None,
            task_mode=3,
            program_units=1,
            tool_in_spindle=3,
            settings=(0.0, 15.0, 0.0),
            actual_position=(2.0, 1.0, 0.5),
            g5x_offset=(0.0, 0.0, 0.0),
            g92_offset=(0.0, 0.0, 0.0),
            tool_offset=(0.0, 0.0, 0.0),
        )
        be_l.err = types.SimpleNamespace(poll=lambda: None)
        be_l.cmd = types.SimpleNamespace(
            mode=lambda _m: None,
            wait_complete=lambda *a: (wait_calls.append(a), 1)[1],
            mdi=lambda s: mdi_calls.append(s),
        )
        with mock.patch.object(lcnc_backend, "_lcnc", fake_lc):
            ok_x, msg_x = lcnc_backend.LinuxCNCBackend.run_mdi(be_l, "(X5) Z-0.25")
            self.assertTrue(ok_x, msg_x)
            self.assertEqual(mdi_calls[0], "G90 G17 G91.1")
            self.assertTrue(mdi_calls[1].startswith("o<dp_slot> call [2] [1] "))
            self.assertIn(" [15] ", mdi_calls[1])
            self.assertGreaterEqual(len(wait_calls), 1)

    def test_voice_assistant_zero_gtk_and_extended_cycles_g1_to_g19(self):
        import os
        from unittest import mock

        native_dir = str(folders.REPO / "server/assistant")
        saved_va = sys.modules.pop("voice_assistant", None)
        try:
            with mock.patch.dict(sys.modules, {"gi": None, "cycles_studio": None}):
                import voice_assistant as va

                summary = va._format_extended_cycles_summary()
                self.assertIn("G14 Helical Thread Milling", summary)
                self.assertIn("G19 NPT Tapered Thread Mill", summary)

                all_cyc = va.lookup_builtin_cycles("")
                self.assertTrue(all_cyc["ok"])
                self.assertGreaterEqual(all_cyc["count"], 23)

                e3 = va.lookup_builtin_cycles("Event 3")
                self.assertEqual(e3["cycles"][0]["words"]["D"]["default"], "0")
                self.assertEqual(e3["cycles"][0]["words"]["D"]["choices"], ["0 - CW", "1 - CCW"])

                g14 = va.lookup_builtin_cycles("G14")
                self.assertEqual(g14["cycles"][0]["words"]["D"]["choices"], ["0 - Right-Hand", "1 - Left-Hand"])

                cases = [
                    ("oval bowl 3 by 1.5 depth -0.3", "1"),
                    ("d-pocket 2.5 by 1 depth -0.3", "2"),
                    ("convex dome diameter 1.8 depth -0.2", "3"),
                    ("cone bore top 2 bottom 0.8 depth -0.4", "4"),
                    ("rounded slot 2.5 by 0.75 depth -0.25", "5"),
                    ("arc slot 2 by 0.6 depth -0.2", "5"),
                    ("trochoid slot 2 by 0.6 depth -0.2", "6"),
                    ("ellipse 2.4 by 1.4 depth -0.25", "7"),
                    ("hex pocket 1.5 across flats depth -0.25", "8"),
                    ("open keyway 1.5 by 0.375 depth -0.2", "9"),
                    ("zig-zag face mill 4 by 3 depth -0.05", "10"),
                    ("rect boss 1.5 by 1.0 depth -0.25", "11"),
                    ("circular boss diameter 1.25 stock 2.5 depth -0.25", "12"),
                    ("helix bore 1.0 depth -0.5", "13"),
                    ("thread mill 3/4-16 internal left hand depth -0.5", "14"),
                    ("hole line 5 holes spacing 0.75 depth -0.5", "15"),
                    ("hole grid 4 by 3 spacing 0.75 depth -0.5", "16"),
                    ("chamfer 0.05 on 0.75 hole 90 deg", "17"),
                    ("t-slot width 0.625 depth -0.5", "18"),
                    ("external 1/2 npt left hand depth -0.6", "19"),
                    ("X5 X2 Y1 Z-0.25 W2 L0.5", "5"),
                    ("(X)G5 Z-0.2", "5"),
                ]
                for phrase, exp_g in cases:
                    calls = va.parse_local_voice_command(phrase)
                    self.assertEqual(len(calls), 1, phrase)
                    self.assertEqual(calls[0][0], "insert_conversational_block", phrase)
                    self.assertEqual(calls[0][1]["event_id"], "X", phrase)
                    self.assertEqual(calls[0][1]["fields"]["G"], exp_g, phrase)

                # a tool over 99 is written twice in the T word: 3 or 4 digits are a tool and its offset
                for phrase, word in (("tool 315", "315315"), ("use tool 211 2000 rpm", "211211"), ("tool 7", "7")):
                    self.assertEqual(va.parse_local_voice_command(phrase)[0][1]["fields"]["T"], word, phrase)

                # Verify D=1 & Z=-0.6 overrides on NPT preset
                npt_calls = va.parse_local_voice_command("external 1/2 npt left hand depth -0.6")
                self.assertEqual(npt_calls[0][1]["fields"]["M"], "1")
                self.assertEqual(npt_calls[0][1]["fields"]["D"], "1")
                self.assertEqual(npt_calls[0][1]["fields"]["Z"], "-0.6")

                # Verify D=1 CW/CCW on G14
                th_calls = va.parse_local_voice_command("thread mill 3/4-16 internal left hand depth -0.5")
                self.assertEqual(th_calls[0][1]["fields"]["D"], "1")
        finally:
            if saved_va is not None:
                sys.modules["voice_assistant"] = saved_va

    def test_mock_backend_live_cycle_start_moves_along_segments(self):
        from lcnc_backend import MockBackend

        be = MockBackend()
        ok, msg = be.load_program_text(
            "(LIVE_MOVE)\n"
            "N1(9)T3 S2400 M3$\n"
            "N2(0)X0.0 Y0.0 Z0.1 G0$\n"
            "N3(1)X2.0 Y1.0 Z-0.25 F30.0$\n"
            "N4(0)Z0.5 G0$\n"
            "N5(9)M5$\n"
            "N6(9)M30$\n"
            "END\n",
            name="LIVE_MOVE.DP",
        )
        self.assertTrue(ok, msg)
        self.assertTrue(be.cycle_start())
        st0 = be.poll()
        self.assertEqual(st0.interp_state, "READING")
        self.assertEqual(st0.tool_in_spindle, 3)
        self.assertEqual(st0.spindle_dir, "CW")
        self.assertGreater(st0.spindle_rpm, 0.0)
        self.assertGreater(st0.raw_exec_line, 0)
        self.assertGreater(st0.exec_line, 0)

        # Simulate elapsed ticks without sleeping long in unit tests
        moved = False
        for _ in range(30):
            be._last_tick -= 0.08
            st = be.poll()
            if any(abs(v) > 1e-4 for v in st.pos_work):
                moved = True
                break
        self.assertTrue(moved, "MockBackend LIVE cycle_start must move pos_work along segments")

        # Pause and resume preserves position
        self.assertTrue(be.motion_stop())
        st_pause = be.poll()
        self.assertTrue(st_pause.paused)
        self.assertEqual(st_pause.interp_state, "PAUSED")
        pos_pause = st_pause.pos_work
        be._last_tick -= 0.2
        self.assertEqual(be.poll().pos_work, pos_pause)
        self.assertTrue(be.cycle_start())
        self.assertEqual(be.poll().interp_state, "READING")

        # Run to completion
        for _ in range(200):
            be._last_tick -= 0.1
            st_end = be.poll()
            if st_end.interp_state == "IDLE":
                break
        self.assertEqual(st_end.interp_state, "IDLE")
        self.assertAlmostEqual(st_end.pos_work[0], 2.0, places=3)
        self.assertAlmostEqual(st_end.pos_work[1], 1.0, places=3)
        self.assertAlmostEqual(st_end.pos_work[2], 0.5, places=3)
        self.assertEqual(st_end.spindle_dir, "STOP")


if __name__ == "__main__":
    unittest.main()
