"""Tests for Classic (classic.py), the kept zeros and the Claude assistant (claude_client.py). No LinuxCNC,
no network: the assistant's answers are made up here."""
from __future__ import annotations

import base64
import dataclasses
import io
import json
import os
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
os.environ.setdefault("CONVOMILL_VOICE_CONFIG_DIR", tempfile.mkdtemp(prefix="dpweb-test-ai-"))

import server  # noqa: E402  (first: it finds the core's folder)
import classic  # noqa: E402
from test_server import real_backend  # noqa: E402

ALL_KEYS = [*classic.DIGITS, *classic.LETTERS, ".", "-", "/", "INCR", "CLEAR", "ENTER", "NEXT EVENT", "EVENT TYPE", "FAULT/STATUS", "RESET",
            *(f"SOFT {i}" for i in range(1, 8)), "SOFT LEFT", "SOFT RIGHT", "GO 0", "GO 3", "GO 99999", "CYCLE START", "JOG X+", "", "SOFT 9", "SOFT X"]
MACHINE = ("machine_on", "home_all", "run_mdi", "zero_axis", "select_wcs", "cycle_start", "set_estop", "jog_cont", "jog_step", "jog_incr")


class ClassicTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.zeros = server.ZEROS_FILE
        server.ZEROS_FILE = Path(self.tmp.name) / "zeros.json"
        self.addCleanup(lambda: setattr(server, "ZEROS_FILE", self.zeros))

    def app(self, real=False, **state):
        be = real_backend() if real else server.make_backend(demo=True)
        # a catalog of its own: some keys store and delete programs
        folder = Path(self.tmp.name) / "programs"
        folder.mkdir(exist_ok=True)
        for name in ("frame_mill.dp", "bolt_circle.dp"):
            (folder / name).write_text((Path(be.program_dir) / name).read_text(encoding="utf-8"), encoding="utf-8")
        be._explicit_program_dir = folder
        app = server.WebConsole(be)
        self.addCleanup(app.stop)
        if state:
            poll = be.poll
            be.poll = lambda: dataclasses.replace(poll(), **state)
        self.calls = []
        for name in MACHINE:
            fn = getattr(be, name, None)
            if callable(fn):
                setattr(be, name, lambda *a, _n=name, _f=fn, **k: (self.calls.append((_n, *a)), _f(*a, **k))[1])
        return app

    def modes(self, app):
        for key in classic.MODES:
            classic.press(app, "MODE SELECT")
            classic.press(app, key)
            self.assertEqual(app.core.mode, classic.MODES[key])
            yield app.core.mode, key

    def test_no_key_moves_or_enables_a_real_machine_that_is_not_ready(self):
        for state in ({"all_homed": False, "homed": (False, False, False)}, {"machine_on": False}, {"estop": True, "machine_on": False}):
            app = self.app(real=True, **state)
            for mode, enter in self.modes(app):
                for key in ALL_KEYS:
                    classic.press(app, "MODE SELECT")
                    classic.press(app, enter)
                    labels = classic.soft_labels(app)
                    if key.startswith("SOFT ") and key[5:].isdigit() and int(key[5:]) <= 7 and labels[int(key[5:]) - 1] == "MACHINE ON":
                        continue                                  # that is what the key is for
                    self.calls.clear()
                    classic.press(app, key)
                    self.assertEqual(self.calls, [], f"{state} {mode} {key}")

    def test_typed_commands_are_refused_too(self):
        app = self.app(real=True, all_homed=False, homed=(False, False, False))
        for enter, text in (("7", "G0X1"), ("5", "PX1"), ("5", "E2"), ("5", "SM1"), ("6", "D3"), ("0", "9X")):
            classic.press(app, "MODE SELECT")
            self.calls.clear()
            for key in (enter, *text, "ENTER"):
                classic.press(app, key)
            self.assertEqual(self.calls, [], text)

    def test_reset_does_not_switch_the_machine_on(self):
        app = self.app(real=True, machine_on=False)
        classic.press(app, "RESET")
        self.assertNotIn("machine_on", [c[0] for c in self.calls])

    def test_home_on_a_real_machine_asks_first(self):
        app = self.app(real=True, all_homed=False, homed=(False, False, False))
        classic.press(app, "MODE SELECT")
        classic.press(app, "0")
        res = classic.press(app, "SOFT 2")
        self.assertTrue(res.get("need_confirm"))
        self.assertEqual(self.calls, [])

    def test_every_screen_can_be_drawn(self):
        app = self.app()
        for mode, _ in self.modes(app):
            for key in ("", "SOFT 3", "SOFT 5", "SOFT RIGHT"):
                classic.press(app, key)
                shown = json.loads(json.dumps(classic.screen(app)))
                self.assertEqual(len(shown["soft"]), 7, mode)

    def test_an_event_is_entered_one_word_at_a_time_and_undone(self):
        app = self.app()
        self.assertTrue(app.catalog_action({"action": "load", "name": "frame_mill.dp"})["ok"])
        n = len(app.core.prog_blocks)
        for key in ("MODE SELECT", "3", "SOFT 5"):
            classic.press(app, key)
        self.assertTrue(classic.screen(app)["picker"])
        for key in ("4", "X", "1", ".", "5", "Y", "-", "2", "ENTER"):
            classic.press(app, key)
        shown = classic.screen(app)
        self.assertEqual((shown["title"], len(app.core.prog_blocks)), ("CIRCLE MILL", n + 1))
        words = {w["l"]: w["val"] for w in shown["words"]}
        self.assertEqual((words["X"], words["Y"]), ("1.5", "-2"))
        while len(app.core.prog_blocks) != n:
            self.assertTrue(app.core.undo_program_edit()["ok"])

    def test_store_and_delete_ask_twice_and_deleted_files_can_be_put_back(self):
        app = self.app()
        self.assertTrue(app.catalog_action({"action": "load", "name": "frame_mill.dp"})["ok"])
        folder = Path(app.backend.program_dir)
        app.core.prog_name = "MINE"
        (folder / "MINE.DP").write_text("(OLD)\nEND\n", encoding="utf-8")
        classic.press(app, "MODE SELECT")
        classic.press(app, "3")
        self.assertFalse(classic.press(app, "SOFT 4")["ok"])
        self.assertIn("OLD", (folder / "MINE.DP").read_text(encoding="utf-8"))
        self.assertTrue(classic.press(app, "SOFT 4")["ok"])
        self.assertNotIn("OLD", (folder / "MINE.DP").read_text(encoding="utf-8"))
        for key in ("MODE SELECT", "C", "GO 0", "SOFT 5"):
            classic.press(app, key)
        first = app.backend.list_catalog()[0].name
        classic.press(app, "SOFT 1")
        self.assertTrue((folder / first).is_file())
        classic.press(app, "SOFT 1")
        self.assertFalse((folder / first).is_file())
        self.assertTrue((folder / ".deleted" / first).is_file())

    # ---- kept zeros
    def test_a_kept_zero_comes_back_for_its_part_and_as_the_default(self):
        app = self.app()
        app.catalog_action({"action": "load", "name": "frame_mill.dp"})
        app.backend.run_mdi("G10 L2 P1 X1.5 Y-2.25 Z-3")
        self.assertTrue(app.setup_action({"action": "keep_zero", "which": "part"})["ok"])
        self.assertTrue(app.setup_action({"action": "keep_zero", "which": "default"})["ok"])
        app.backend.run_mdi("G10 L2 P1 X0 Y0 Z-1")
        self.assertTrue(app.setup_action({"action": "use_zero", "which": "part"})["ok"])
        self.assertEqual([round(float(v), 4) for v in app.backend.poll().g5x_offset[:3]], [1.5, -2.25, -1.0])       # Z is left alone
        app.catalog_action({"action": "load", "name": "bolt_circle.dp"})
        zeros = app.setup_dict()["zeros"]
        self.assertIsNone(zeros["part"])
        self.assertEqual(zeros["default"]["x"], 1.5)
        self.assertFalse(app.setup_action({"action": "use_zero", "which": "part"})["ok"])
        self.assertFalse(server.ZEROS_FILE.exists())            # the demo never writes the machine's file

    def test_a_real_machine_keeps_zeros_only_when_homed(self):
        app = self.app(real=True, all_homed=False)
        self.assertFalse(app.setup_action({"action": "keep_zero", "which": "default"})["ok"])
        self.assertFalse(server.ZEROS_FILE.exists())
        server.ZEROS_FILE.write_text('{"default": {"x": 1, "y": 2, "units": "inch"}}', encoding="utf-8")
        self.calls.clear()
        self.assertFalse(app.setup_action({"action": "use_zero", "which": "default"})["ok"])
        self.assertEqual(self.calls, [])
        server.ZEROS_FILE.write_text('{"default": {"x": "a"}, "parts": 3}', encoding="utf-8")
        self.assertEqual(app.setup_dict()["zeros"], {"default": None, "part": None})


class ClaudeTests(unittest.TestCase):
    def setUp(self):
        # (the programs that the assistant makes here are thrown away with it: in the folder of all tests the next ones would find a GUESS.dp)
        own = tempfile.TemporaryDirectory()
        self.addCleanup(own.cleanup)
        self.enterContext(mock.patch.dict(os.environ, {"CONVOMILL_VOICE_CONFIG_DIR": own.name}))
        self.app = server.WebConsole(server.make_backend(demo=True))
        self.addCleanup(self.app.stop)
        self.svc = self.app._ensure_ai()
        self.assertIsNotNone(self.svc, self.app._ai_error)
        self.client = self.svc.ptt_client
        self.svc.cfg["ai_provider"] = "claude"
        self.asked = []

    def answers(self, *answers):
        todo = list(answers)
        self.client._ask = lambda system, prompt, schema, images=(): (self.asked.append((system, prompt)), todo.pop(0))[1]

    def test_its_calls_run_through_the_same_tools(self):
        self.answers({"calls": [{"tool": "generate_cad_and_cam_part", "args": {"part_spec": {
            "name": "TESTPL", "units": "inch", "material": "aluminum", "origin": "corner", "stock": {"x": 3, "y": 2, "z": 0.5},
            "features": [{"type": "bore", "cx": 1.5, "cy": 1, "diameter": 1, "depth": -0.5, "tool": "T3"}]}}}], "reply": "Made it.", "done": True})
        res = self.client.run_turn(text_prompt="a plate")
        self.assertTrue(res["ok"], res)
        self.assertEqual((res["reply"], res["provider"], len(self.asked)), ("Made it.", "CLAUDE", 1))
        self.assertIn("TESTPL", str(self.app.backend.program_info().get("title")))

    def test_a_failed_call_goes_back_once_and_unknown_tools_do_not_run(self):
        self.answers({"calls": [{"tool": "write_dp_program", "args": {"dp_text": ""}}, {"tool": "Bash", "args": {"command": "ls"}}], "reply": "", "done": True},
                     {"calls": [], "reply": "Which size?", "done": True})
        res = self.client.run_turn(text_prompt="something")
        self.assertEqual([a["tool"] for a in res["actions"]], ["write_dp_program"])
        self.assertIn("requires non-empty", self.asked[1][1])
        self.assertEqual(res["reply"], "Which size?")

    def test_a_failure_is_told_not_raised(self):
        def broken(*_a):
            raise RuntimeError("not signed in")
        self.client._ask = broken
        res = self.client.run_turn(text_prompt="a plate")
        self.assertEqual((res["ok"], res["error"]), (False, "Claude: not signed in"))

    def test_the_answer_is_found_after_other_lines(self):
        import claude_client
        good = {"type": "result", "is_error": False, "structured_output": {"calls": []}}
        self.assertEqual(claude_client.parse_answer("[warning] {x\n" + json.dumps(good)), good)
        self.assertEqual(claude_client.parse_answer(json.dumps([{"type": "system"}, good])), good)
        self.assertIsNone(claude_client.parse_answer("nothing"))

    def test_the_choice_is_kept_and_checked(self):
        self.assertFalse(self.app.ai_action({"action": "provider", "provider": "other"})["ok"])
        res = self.app.ai_action({"action": "provider", "provider": "gemini"})
        self.assertEqual((res["ok"], res["ai"]["provider"]), (True, "gemini"))


class PictureTests(ClaudeTests):
    PNG = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"\0" * 40).decode("ascii")

    def test_only_real_pictures_are_taken_and_named_by_their_contents(self):
        from claude_client import IMAGE_MAX, check_image
        self.assertEqual(check_image({"mime": "image/jpeg", "data": self.PNG})[0]["mime"], "image/png")
        b64 = lambda raw: base64.b64encode(raw).decode("ascii")  # noqa: E731
        for bad in (None, "x", {}, {"data": 3}, {"data": "%%%"}, {"data": b64(b"<svg onload=x>")}, {"data": b64(b"RIFF0000AVI ")}, {"data": b64(b"")},
                    {"mime": "image/png", "data": "A" * (IMAGE_MAX * 2)}):
            image, why = check_image(bad)
            self.assertIsNone(image)
            self.assertTrue(why)
        self.assertFalse(self.app.ai_action({"action": "send", "text": "make it", "image": {"data": "%%%"}})["ok"])

    def test_a_picture_reaches_claude_with_its_words(self):
        got = {}
        self.client._ask = lambda system, prompt, schema, images=(): (got.update(prompt=prompt, images=images), {"calls": [], "reply": "How thick?", "done": True})[1]
        image = {"mime": "image/png", "data": self.PNG}
        res = self.client.run_turn(text_prompt="but 3/4 thick", images=[image])
        self.assertEqual((res["reply"], got["images"]), ("How thick?", [image]))
        self.assertIn("picture is attached", got["prompt"])
        self.assertIn("but 3/4 thick", got["prompt"])

    def test_the_answer_to_a_question_about_a_picture_still_has_the_picture(self):
        got = []
        self.client._ask = lambda system, prompt, schema, images=(): (got.append((prompt, list(images))), {"calls": [], "reply": "How thick?", "done": True})[1]
        image = {"mime": "image/png", "data": self.PNG}

        def say(text, images=None):
            self.svc._record_turn(res=self.client.run_turn(text_prompt=text, chat=self.svc.active_session_id, **({"images": images} if images else {})), user_text=text)
        say("the bracket", [image])
        say("half an inch")
        self.assertEqual(got[-1][1], [image])
        self.assertIn("attached again", got[-1][0])
        self.assertTrue(got[-1][0].endswith("half an inch"))
        turns = [t["user_text"] for t in self.app.ai_dict()["turns"]]
        self.assertEqual(turns[-2:], ["[picture] the bracket", "half an inch"])
        plate = lambda name: {"calls": [{"tool": "generate_cad_and_cam_part", "args": {"part_spec": {"name": name, "stock": {"x": 2, "y": 2, "z": 0.5}, "features": [{"type": "hole", "at": [[1, 1]], "dia": 0.25, "depth": "through"}]}}}], "reply": "Made.", "done": True}  # noqa: E731
        answers = [plate("BRACKET"), plate("BRACKET"), plate("OTHER")]
        ask, self.client._ask = self.client._ask, lambda system, prompt, schema, images=(): (got.append((prompt, list(images))), answers.pop(0))[1]
        for words in ("and through", "deeper", "now a 2 by 2 plate"):
            say(words)
            self.assertEqual(got[-1][1], [image])
        self.client._ask = ask
        say("with two holes")                                       # another part since: the drawing is done with
        self.assertEqual(got[-1][1], [])
        say("the bracket again", [image])
        self.svc.new_session()
        say("a 2 by 2 plate")                                       # another chat: the picture is not part of it
        self.assertEqual(got[-1][1], [])
        say("this one", [{**image, "mime": "image/jpeg"}])
        self.assertEqual(got[-1][1][0]["mime"], "image/jpeg")

    def lowest(self) -> float:
        return round(min(s["end"][2] for s in self.app.program_dict()["result"]["segments"]), 3)

    def plate(self, name: str, z: float, units: str = "inch", dia: float = 1.0) -> dict:
        k = 25.4 if units == "mm" else 1
        return {"calls": [{"tool": "generate_cad_and_cam_part", "args": {"part_spec": {"name": name, "units": units, "stock": {"x": 3 * k, "y": 2 * k, "z": z * k}, "features": [{"type": "hole", "at": [[1.5 * k, k]], "dia": dia * k, "depth": "through"}]}}}], "reply": "Made.", "done": True}

    def submit(self, text: str) -> None:
        self.svc.submit_text_command(text)
        for _ in range(200):
            if self.svc.state == "IDLE":
                return
            time.sleep(0.02)
        self.fail("still busy")

    def test_undo_brings_back_program_units_block_and_model_together(self):
        answers = [self.plate("PLATE", 1), self.plate("PLATE", 0.5), self.plate("OTHER", 0.5, "mm")]
        self.client._ask = lambda *_a, **_k: answers.pop(0)
        self.submit("1 thick")
        first = (self.lowest(), self.app.program_dict()["workpiece"], self.app.part_dict()["script"])
        self.assertAlmostEqual(first[0], -1.32)                    # (a drill's point comes out of it)
        self.submit("half as thick")
        self.assertAlmostEqual(self.lowest(), -0.82)
        self.assertEqual(self.app.program_dict()["workpiece"]["min"][2], -0.5)
        self.submit("another, in mm")
        self.assertAlmostEqual(self.lowest(), -0.82, places=2)
        rev = self.app._cad_rev
        turn = self.app.ai_dict()
        self.assertEqual(turn["undo_turn"], turn["turns"][-1]["turn_index"])
        self.assertTrue(self.app.ai_action({"action": "undo"})["ok"])
        self.assertAlmostEqual(self.lowest(), -0.82)                                      # inches again, not -0.52 mm or 13 in
        self.assertEqual(self.app.program_dict()["title"].upper(), "PLATE.DP")
        self.assertGreater(self.app._cad_rev, rev)
        self.assertIsNone(self.app.ai_dict()["undo_turn"])
        self.assertTrue(self.app.ai_action({"action": "undo"})["ok"])
        self.assertEqual((self.lowest(), self.app.program_dict()["workpiece"], self.app.part_dict()["script"]), first)

    def test_whatever_stops_the_assistant_is_said(self):
        self.client._ask = lambda *_a, **_k: {}["x"]
        self.submit("a plate")
        self.assertIn("KeyError", self.app.ai_dict()["turns"][-1]["error"])

    def test_a_part_made_anew_is_not_judged_by_the_script_of_the_one_before(self):
        answers = [self.plate("PLATE", 0.5), self.plate("PLATE", 0.5, dia=0.75)]
        self.client._ask = lambda *_a, **_k: answers.pop(0)
        self.submit("a plate")
        own = self.app.part_dict()["script"] + "\n# mine\n"
        self.assertTrue(self.app.set_part({"title": self.app.part_dict()["title"], "script": own, "setup": "top"})["ok"])
        self.submit("a smaller hole")
        self.assertIn("Cylinder(0.3750", self.app.part_dict()["script"])
        self.assertTrue(self.app.ai_action({"action": "undo"})["ok"])
        self.assertIn("# mine", self.app.part_dict()["script"])

    def test_undo_is_offered_under_the_turn_that_changed_the_program(self):
        bad = self.plate("GUESS", 0.5)
        bad["calls"][0]["args"]["part_spec"]["features"][0]["depth"] = 7
        answers = [self.plate("GUESS", 0.5), bad, bad, {"calls": [], "reply": "How deep?", "done": True}]
        self.client._ask = lambda *_a, **_k: answers.pop(0) if answers else {"calls": [], "reply": "Sorry?", "done": True}
        self.submit("a plate")
        n = self.app.ai_dict()["turns"][-1]["turn_index"]
        self.submit("deeper")
        self.assertEqual(self.app.ai_dict()["undo_turn"], n)
        self.assertGreater(self.app.ai_dict()["turns"][-1]["turn_index"], n)

    def test_a_part_made_during_a_run_is_loaded_when_the_run_ends(self):
        answers = [self.plate("PLATE", 0.5), self.plate("PLATE", 0.5, dia=0.75)]
        self.client._ask = lambda *_a, **_k: answers.pop(0)
        self.submit("a plate")
        version = self.app.backend.program_version()
        idle, self.app._machine_idle = self.app._machine_idle, lambda _st: False
        real = self.app.backend.poll
        self.app.backend.poll = lambda: dataclasses.replace(real(), interp_state="READING")
        self.submit("a smaller hole")
        self.assertEqual(self.app.backend.program_version(), version)
        self.assertTrue(self.app._pending_load)
        self.app.backend.poll, self.app._machine_idle = real, idle
        res = self.app.command("cycle_start", {"prog_version": version})
        self.assertFalse(res["ok"])                                                          # not the one that is shown
        self.assertIn("has changed", res["message"])
        self.app.sync_program_to_backend()
        self.assertGreater(self.app.backend.program_version(), version)
        self.assertRegex("".join(self.app.program_dict()["lines"]), r"[RK]0\.375")

    def test_a_cut_does_not_start_while_the_assistant_works_on_the_program(self):
        version = self.app.backend.program_version()
        self.svc.state = "BUSY"
        self.assertIn("wait for it", self.app.command("cycle_start", {"prog_version": version})["message"])
        self.svc.state = "IDLE"
        self.assertNotIn("wait for it", self.app.command("cycle_start", {"prog_version": version})["message"])

    def test_a_picture_stays_in_its_chat(self):
        got = []
        self.client._ask = lambda system, prompt, schema, images=(): (got.append(list(images)), {"calls": [], "reply": "How thick?", "done": True})[1]
        a, b = ({"mime": "image/png", "data": self.PNG}, {"mime": "image/jpeg", "data": self.PNG})
        for chat, words, images, sent in (("A", "", [a], [a]), ("B", "", [b], [b]), ("A", "half an inch", None, [a]), ("B", "an inch", None, [b]), ("C", "a 2 by 2 plate", None, []), ("A", "the bracket " * 80, [a], [a]), ("A", "thicker", None, [a])):
            self.client.run_turn(text_prompt=words, chat=chat, **({"images": images} if images else {}))
            self.assertEqual(got[-1], sent, (chat, words[:20]))

    def test_a_turn_ends_up_in_the_chat_it_was_asked_in(self):
        first = self.svc.active_session_id
        gate, asked = threading.Event(), threading.Event()
        self.client._ask = lambda *_a, **_k: (asked.set(), gate.wait(5), {"calls": [], "reply": "Yes.", "done": True})[2]
        self.svc.submit_text_command("the bracket")
        self.assertTrue(asked.wait(5))
        other = self.svc.new_session()["id"]
        gate.set()
        for _ in range(100):
            if self.svc.state == "IDLE":
                break
            time.sleep(0.05)
        self.assertEqual([t["user_text"] for t in self.svc.session_store.read_session_records(first) if t.get("user_text")][-1:], ["the bracket"])
        self.assertEqual([t for t in self.svc.session_store.read_session_records(other) if t.get("user_text")], [])
        self.assertEqual(self.client._history, [])

    def test_without_an_ai_a_picture_is_refused_once_and_commands_go_on(self):
        self.svc.cfg["ai_provider"] = "gemini"
        self.assertFalse(self.client.run_turn(text_prompt="this", chat="A", images=[{"mime": "image/png", "data": self.PNG}], api_key="")["ok"])
        self.assertTrue(self.client.run_turn(text_prompt="a 4 by 3 plate 0.5 thick with a 1 inch bore", chat="A", api_key="")["ok"])

    def test_stop_while_a_part_is_being_built(self):
        asked = []

        def ask(*_a, **_k):
            asked.append(1)
            self.client._cancel_ev.set()                       # pressed during the call that follows
            return {"calls": [{"tool": "answer_operator_question", "args": {}}], "reply": "", "done": False}
        self.client._ask = ask
        res = self.client.run_turn(text_prompt="a plate")
        self.assertTrue(res.get("cancelled"))
        self.assertEqual(len(asked), 1)

    def test_a_picture_goes_in_as_a_streamed_message(self):
        import claude_client
        seen = {}

        class In(io.StringIO):
            def close(self):
                seen["in"] = self.getvalue()

        def ev(**e):
            return json.dumps({"type": "stream_event", "event": e}) + "\n"
        answer = {"calls": [{"tool": "generate_cad_and_cam_part", "args": {"part_spec": {"stock": {"x": 4, "y": 3, "z": 0.5}, "features": []}}}], "reply": "ok", "done": True}
        lines = (json.dumps({"type": "system"}) + "\n" + ev(type="content_block_delta", delta={"type": "thinking_delta", "thinking": "A plate."})
                 + ev(type="content_block_start", content_block={"type": "tool_use"}) + ev(type="content_block_delta", delta={"type": "input_json_delta", "partial_json": json.dumps(answer)})
                 + ev(type="content_block_stop") + json.dumps({"type": "result", "is_error": False, "structured_output": answer}) + "\n")

        class Proc:
            old = False

            def __init__(self, cmd, cwd=None, **_kw):
                seen["cmd"], seen["cwd"] = cmd, Path(cwd)
                no = Proc.old and "--thinking-display" in cmd
                self.stdin, self.stdout, self.stderr = In(), io.StringIO("" if no else lines), io.StringIO("error: unknown option '--thinking-display'" if no else "")

            def wait(self, _s=None):
                return 0

            def kill(self):
                pass
        self.addCleanup(setattr, claude_client.subprocess, "Popen", claude_client.subprocess.Popen)
        self.addCleanup(setattr, claude_client, "find_claude", claude_client.find_claude)
        claude_client.subprocess.Popen, claude_client.find_claude = Proc, lambda: "claude"
        ans = self.client._ask("system", "words", {"type": "object"}, [{"mime": "image/png", "data": self.PNG}])
        self.assertEqual(ans["reply"], "ok")
        content = json.loads(seen["in"])["message"]["content"]
        self.assertEqual([c["type"] for c in content], ["image", "text"])
        self.assertEqual(seen["cmd"][seen["cmd"].index("--tools") + 1], "")          # none of Claude Code's own tools
        self.assertEqual(list(seen["cwd"].iterdir()), [])                             # none of anybody's files
        self.assertEqual(seen["cwd"].parent, claude_client.ai_keys.settings_dir())    # not in /tmp, which Windows may not see
        # the console's instructions go in by stdin: as an argument they are too long for Windows
        self.client._ask("system " * 9000, "words", {"type": "object"})
        self.assertLess(len(" ".join(seen["cmd"])), 8000)
        self.assertIn("system " * 9000, seen["in"])
        self.assertTrue(seen["in"].endswith("</console>\n\nwords"))
        # what it thinks and makes is told while it is written
        told = []
        self.client._tell = lambda kind, **kw: told.append((kind, kw))
        self.client._ask("system", "words", {"type": "object"})
        self.assertEqual(told[0], ("thought_delta", {"text": "A plate."}))
        self.assertEqual(told[-1], ("doing", {"lines": ["Block, 4 x 3 x 0.5 in"], "reply": "ok"}))
        # an older Claude Code does not know how to show its thoughts: without them, then
        Proc.old = True
        self.assertEqual(self.client._ask("system", "words", {"type": "object"})["reply"], "ok")
        self.assertNotIn("--thinking-display", seen["cmd"])

    def test_what_is_said_is_written_down_and_goes_to_claude(self):
        import claude_client
        got, told = [], []
        self.addCleanup(setattr, claude_client, "hear", claude_client.hear)
        claude_client.hear = lambda wav, key, model: ("a plate, 4 by 3", "")
        self.client._ask = lambda system, prompt, schema, images=(): (got.append(prompt), {"calls": [], "reply": "How thick?", "done": True})[1]
        res = self.client.run_turn(wav_bytes=b"RIFF", api_key="k", on_progress=told.append)
        self.assertEqual((res["provider"], res["transcript"], res["reply"]), ("CLAUDE", "a plate, 4 by 3", "How thick?"))
        self.assertIn("OPERATOR: a plate, 4 by 3", got[0])
        self.assertIn("a plate, 4 by 3", [t.get("text") for t in told if t["kind"] == "transcript"])
        claude_client.hear = lambda wav, key, model: ("", "Nothing was heard")
        res = self.client.run_turn(wav_bytes=b"RIFF", api_key="k")
        self.assertEqual((res["ok"], res["error"], len(got)), (False, "Nothing was heard", 1))

    def test_windows_programs_start_where_windows_can_see(self):
        import ai_keys
        import audio_io
        seen = []

        def popen(cmd, **kw):
            seen.append(kw.get("cwd"))
            raise OSError("no")
        self.addCleanup(setattr, audio_io.subprocess, "Popen", audio_io.subprocess.Popen)
        audio_io.subprocess.Popen = popen
        rec = audio_io.AudioRecorder()
        rec.backend = "arecord"
        self.assertFalse(rec.start())
        self.assertEqual(seen, [ai_keys.empty_folder()])

    def test_a_picture_reaches_gemini_and_the_built_in_reader_says_it_can_not_read_it(self):
        import voice_assistant as va
        self.svc.cfg["ai_provider"] = "gemini"
        res = self.client.run_turn(text_prompt="this", images=[{"mime": "image/png", "data": self.PNG}], api_key="")
        self.assertFalse(res["ok"])
        self.assertIn("needs an AI", res["error"])
        sent = {}

        class Answer:
            ok, status_code, headers = True, 200, {"content-type": "application/json"}

            def json(self):
                return {"candidates": [{"content": {"role": "model", "parts": [{"text": "How thick?"}]}}]}

            def close(self):
                pass
        self.addCleanup(setattr, va.requests, "post", va.requests.post)
        va.requests.post = lambda url, **kw: (sent.update(json.loads(json.dumps(kw["json"]))), Answer())[1]
        self.client.run_turn(text_prompt="this", images=[{"mime": "image/png", "data": self.PNG}], api_key="k")
        parts = sent["contents"][-1]["parts"]
        self.assertEqual(parts[0]["inlineData"], {"mimeType": "image/png", "data": self.PNG})
        self.assertIn("this", parts[1]["text"])


if __name__ == "__main__":
    unittest.main()
