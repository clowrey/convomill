#!/usr/bin/env python3
"""Tests for Claude with a key of one's own (claude_key.py), the keys (ai_keys.py) and what it costs (ai_costs.py), against a stand-in for the
API (pretend_claude.py). Nothing here reaches the network, reads a real key or writes into a real settings folder."""
from __future__ import annotations

import contextlib
import io
import json
import os
import stat
import subprocess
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
import server  # noqa: E402
import ai_costs  # noqa: E402
import ai_keys  # noqa: E402
import claude_client  # noqa: E402
import claude_key  # noqa: E402
import login  # noqa: E402
import voice_assistant as va  # noqa: E402
from pretend_claude import PretendClaude, Refuse, call, spec_of  # noqa: E402
from test_login import Shop, WORD  # noqa: E402

KEY = "sk-ant-pretend-0123456789abcdefWXYZ"
PLATE = {"units": "inch", "stock": [3, 2, 0.5], "features": [{"type": "hole", "at": [[1.5, 1]], "dia": 0.5}]}
MAKE = call("generate_cad_and_cam_part", {"part_spec": spec_of(PLATE, "KEYPL")})
PNG = "iVBORw0KGgoAAAA="


def text(t: str) -> dict:
    return {"type": "text", "text": t}


class Own(unittest.TestCase):
    """A settings folder of its own, no key in the environment, and the stand-in as the only place a key can go to."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name) / "shop"
        self.api = PretendClaude(lambda b: self.answer(b)).start()
        self.addCleanup(self.api.stop)
        env = {k: v for k, v in os.environ.items() if k not in ("ANTHROPIC_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY")}
        self.enterContext(mock.patch.dict(os.environ, {**env, "DP_WEB_LOGIN": str(self.dir / "login.json"), "CONVOMILL_VOICE_CONFIG_DIR": str(self.dir / "voice"), "ANTHROPIC_BASE_URL": self.api.url}, clear=True))
        self.enterContext(mock.patch.multiple(va, VOICE_CONFIG_DIR=self.dir / "voice", VOICE_CONFIG_FILE=self.dir / "voice/config.json", VOICE_KEY_FILE=self.dir / "voice/api_key"))
        self.todo: list = []

    def answer(self, _body):
        a = self.todo.pop(0)
        if isinstance(a, Exception):
            raise a
        return a


class Console(Own):
    def setUp(self):
        super().setUp()
        self.app = server.WebConsole(server.make_backend(demo=True))
        self.addCleanup(self.app.stop)
        self.svc = self.app._ensure_ai()
        self.client = self.svc.ptt_client
        self.svc.cfg["ai_provider"] = "claude_key"
        self.said: list = []

    def key(self):
        ai_keys.save_claude_key(KEY)

    def turn(self, *answers, words="a plate", **kw):
        self.todo = list(answers)
        return self.client.run_turn(text_prompt=words, on_progress=self.said.append, **kw)


class Turns(Console):
    def setUp(self):
        super().setUp()
        self.key()

    def test_its_calls_run_through_the_same_tools(self):
        res = self.turn([text("On it."), MAKE], [text("Made it, "), text("with a through hole.")], chat="A")
        self.assertTrue(res["ok"], res)
        self.assertEqual((res["reply"], [a["tool"] for a in res["actions"]]), ("Made it, with a through hole.", ["generate_cad_and_cam_part"]))
        self.assertIn("KEYPL", str(self.app.backend.program_info().get("title")))
        first, second = self.api.asked
        self.assertEqual([t["name"] for t in first["tools"]], [d["name"] for d in va.GEMINI_TOOL_DECLARATIONS])       # the same tools
        told = "".join(s["text"] for s in first["system"])
        self.assertIn(va.build_system_instruction(self.svc.proxy.get_context())[:3000], told)                          # the same instructions
        self.assertIn("A size that is needed and was not given", told)
        self.assertEqual((first["model"], first["output_config"], first["stream"], first["fallbacks"]), ("claude-opus-5-6", {"effort": "medium"}, True, "default"))
        self.assertEqual(second["messages"][:1], first["messages"])                                                    # only ever added to
        self.assertEqual([b["type"] for b in second["messages"][1]["content"]], ["thinking", "text", "tool_use"])
        self.assertIn('"ok": true', second["messages"][2]["content"][0]["content"])
        self.assertEqual("".join(e["text"] for e in self.said if e["kind"] == "reply_delta"), "On it.Made it, with a through hole.")

    def test_the_long_instructions_come_out_of_the_cache(self):
        res = self.turn([MAKE], [text("Made.")])
        again = self.turn([text("Fine.")], words="is it done?")
        marks = [s.get("cache_control") for s in self.api.asked[0]["system"]]
        self.assertEqual(marks, [{"type": "ephemeral", "ttl": "1h"}] * 2 + [None])
        self.assertTrue(self.api.asked[0]["system"][1]["text"].startswith("\nActive Tool Table: "))
        self.assertEqual("".join(claude_key.three_parts("a\nActive Tool Table: b\nCurrent Program (c")), "a\nActive Tool Table: b\nCurrent Program (c")
        self.assertEqual(claude_key.three_parts("no such words"), ["no such words"])
        self.assertLess(again["cost"]["usd"], res["cost"]["usd"] / 5)                   # another program by now, the rest the same

    def test_a_failed_call_goes_back_and_what_is_no_tool_does_not_run(self):
        res = self.turn([call("write_dp_program", {"name": "X", "dp_program_text": "", "dp_text": "", "prog_name": "X"}), call("Bash", {"command": "ls"}), call("edit_conversational_block", {})], [text("Which size?")])
        self.assertEqual([a["tool"] for a in res["actions"]], ["write_dp_program"])
        back = self.api.asked[1]["messages"][-1]["content"]
        self.assertEqual([r["is_error"] for r in back], [True, True, True])
        self.assertIn("no tool Bash", back[1]["content"])
        self.assertIn("Missing", back[2]["content"])
        self.assertEqual(res["reply"], "Which size?")

    def test_a_call_that_is_no_json_or_comes_twice_does_not_run(self):
        res = self.turn([{**MAKE, "raw": '{"part_spec": {"name": "BRO'}], [MAKE], [MAKE], [text("Done.")])
        self.assertEqual(len(res["actions"]), 1)
        self.assertIn("no JSON", self.api.asked[1]["messages"][-1]["content"][0]["content"])
        self.assertIn("done already", self.api.asked[3]["messages"][-1]["content"][0]["content"])

    def test_it_ends_after_a_few_steps(self):
        res = self.turn(*[[call("lookup_builtin_cycles", {"query": str(i)})] for i in range(20)])
        self.assertEqual(len(self.api.asked), claude_key.STEPS)
        self.assertEqual(len(res["actions"]), claude_key.STEPS)

    def test_a_picture_and_the_other_model(self):
        self.app.ai_action({"action": "key_model", "model": "claude-sonnet-5-6"})
        self.turn([text("How thick is it?")], words="this", images=[{"mime": "image/png", "data": PNG}])
        asked = self.api.asked[0]
        self.assertEqual(asked["model"], "claude-sonnet-5-6")
        self.assertEqual([b["type"] for b in asked["messages"][0]["content"]], ["image", "text"])
        self.assertIn("picture is attached", asked["messages"][0]["content"][1]["text"])

    def test_what_goes_wrong_is_said_in_plain_words_and_nothing_runs(self):
        for words, *answers in (
                ("not accepted", Refuse(401, "authentication_error", "invalid x-api-key")),
                ("no credit left", Refuse(402, "billing_error", "x")),
                ("own spending limit", Refuse(429, "rate_limit_error", "x", "enforced_spend_limit_reached")),
                ("Wait a minute", Refuse(429, "rate_limit_error", "x", "", {"retry-after": "60"})),
                ("Choose the other one", Refuse(404, "not_found_error", "model: x")),
                ("Your credit balance is too low", Refuse(400, "invalid_request_error", "Your credit balance is too low")),
                ("smaller picture", Refuse(413, "request_too_large", "x")),
                ("declined this one: too sharp", {"blocks": [text("I can"), MAKE], "stop": "refusal", "details": {"type": "refusal", "category": None, "explanation": "too sharp"}}),
                ("too long", {"blocks": [MAKE], "stop": "max_tokens"}),
                ("stopped in the middle", {"blocks": [MAKE], "stop": "something_new"}),
                ("lost before", {"blocks": [MAKE], "cut": 6}),
                ("too much to do", {"blocks": [MAKE], "error": "overloaded_error"})):
            with self.subTest(words):
                res = self.turn(*answers)
                self.assertIn(words, res["error"])
                self.assertEqual((res["ok"], res["actions"]), (False, []))
                self.assertNotIn("pretend", res["error"])

    def test_what_may_pass_is_tried_again(self):
        with mock.patch.object(claude_key.threading.Event, "wait", lambda _s, _t=None: False):
            res = self.turn(Refuse(529, "overloaded_error", "x"), Refuse(500, "api_error", "x"), [text("Here.")])
            self.assertEqual(res["reply"], "Here.")
            self.assertIn("too much to do", self.turn(*[Refuse(529, "overloaded_error", "x")] * 9)["error"])
        self.assertEqual(len(self.todo), 9 - claude_key.TRIES)

    def test_no_network(self):
        self.api.stop()
        with mock.patch.object(claude_key.threading.Event, "wait", lambda _s, _t=None: False):
            res = self.turn()
        self.assertIn("No connection", res["error"])
        os.environ["ANTHROPIC_BASE_URL"] = "http://example.com"
        self.assertIn("the key is not sent there", self.turn()["error"])

    def test_a_second_model_takes_over_what_the_first_declined(self):
        its = [{"type": "message", "model": "claude-opus-5-6", "input_tokens": 1000, "output_tokens": 100},
               {"type": "fallback_message", "model": "claude-opus-4-8", "input_tokens": 1000, "output_tokens": 1000}]
        blocks = [text("Well"), {**MAKE, "id": "toolu_first"}, {"type": "fallback", "from": {"model": "claude-opus-5-6"}, "to": {"model": "claude-opus-4-8"}}, {**MAKE, "id": "toolu_second"}]
        res = self.turn({"blocks": blocks, "model": "claude-opus-4-8", "iterations": its}, [text("Made.")])
        self.assertEqual(len(res["actions"]), 1)
        self.assertEqual([b["type"] for b in self.api.asked[1]["messages"][1]["content"]], ["text", "fallback", "tool_use"])
        self.assertGreater(res["cost"]["usd"], 0.004 + 0.002 + 0.005 + 0.025)

    def test_stop_ends_it_and_what_was_said_by_then_is_counted(self):
        self.api.slow = 0.05
        self.todo = [[text("word " * 400)]]
        threading.Timer(0.6, self.client.cancel).start()
        t0 = time.monotonic()
        res = self.client.run_turn(text_prompt="a plate")
        self.assertLess(time.monotonic() - t0, 3)
        self.assertTrue(res["cancelled"])
        self.assertGreater(res["cost"]["usd"], 0)

    def test_without_a_key_nothing_is_sent(self):
        ai_keys.save_claude_key("")
        res = self.turn([MAKE])
        self.assertIn("no Claude key yet", res["error"])
        self.assertEqual(self.api.heads, [])

    def test_speech_still_goes_to_gemini(self):
        self.assertIn("GEMINI", self.client.run_turn(wav_bytes=b"RIFF")["error"])


class Costs(Own):
    def test_the_prices(self):
        u = {"input_tokens": 1000, "output_tokens": 2000, "cache_read_input_tokens": 10000, "cache_creation_input_tokens": 5000, "cache_creation": {"ephemeral_1h_input_tokens": 4000, "ephemeral_5m_input_tokens": 1000}}
        self.assertAlmostEqual(ai_costs.dollars("claude-opus-5-6", u), 0.004 + 0.04 + 0.002 + 0.032 + 0.005)
        self.assertAlmostEqual(ai_costs.dollars("claude-sonnet-5-6", u), (0.004 + 0.04 + 0.002 + 0.032 + 0.005) / 2)
        self.assertGreater(ai_costs.dollars("claude-next", u), ai_costs.dollars("claude-opus-5-6", u))
        self.assertEqual(ai_costs.dollars("claude-opus-5-6", {"input_tokens": None, "output_tokens": -3, "cache_creation": None}), 0)
        for m in claude_key.MODELS:
            self.assertIn(m, ai_costs.PRICES)
        self.assertRegex(ai_costs.PRICES_OF, r"^\d{4}-\d\d-\d\d$")

    def test_a_part_a_day_a_month(self):
        now = [time.mktime((2026, 12, 30, 12, 0, 0, 0, 0, -1))]
        s = ai_costs.Spent(clock=lambda: now[0])
        u = {"input_tokens": 250000}                                   # a dollar
        s.turn("A", "", s.note("claude-opus-5-6", u))                  # it asked back
        self.assertEqual(s.says("PLATE", "A")["part"]["usd"], 1)
        s.turn("A", "PLATE", s.note("claude-opus-5-6", u))
        s.turn("B", "OTHER", s.note("claude-opus-5-6", u))
        self.assertEqual([s.says("PLATE", "A")[k]["usd"] for k in ("part", "today", "month")], [2, 3, 3])
        self.assertEqual(s.says("OTHER", "A")["part"]["usd"], 1)
        now[0] += 86400
        self.assertEqual([s.says()[k]["usd"] for k in ("today", "month")], [0, 3])
        now[0] += 86400
        self.assertEqual(s.says()["month"]["usd"], 0)
        self.assertEqual(stat.S_IMODE(s.path.stat().st_mode), 0o600)

    def test_the_limit(self):
        s = ai_costs.Spent()
        for bad in ("20", -1, True, float("nan"), float("inf"), 1e9, [1]):
            self.assertTrue(s.set_limit(bad), bad)
        self.assertEqual(s.set_limit(2), "")
        s.note("claude-opus-5-6", {"input_tokens": 499000})
        self.assertIsNone(s.over())
        s.note("claude-opus-5-6", {"input_tokens": 1000})
        self.assertEqual(s.over(), {"spent": 2.0, "limit": 2.0})
        self.assertEqual(s.set_limit(None), "")
        self.assertIsNone(s.over())

    def test_side_by_side_nothing_is_lost_and_a_broken_file_is_kept(self):
        all_ = [threading.Thread(target=lambda: [ai_costs.Spent().note("claude-opus-5-6", {"input_tokens": 250}) for _ in range(10)]) for _ in range(6)]
        [t.start() for t in all_]
        [t.join() for t in all_]
        s = ai_costs.Spent()
        self.assertAlmostEqual(s.says()["today"]["usd"], 0.06)
        s.path.write_text('{"days": 3')
        self.assertEqual(s.says()["today"]["usd"], 0)
        self.assertEqual(s.path.with_suffix(".bad.json").read_text(), '{"days": 3')

    def test_over_the_limit_it_asks(self):
        c = Console("setUp")
        self.enterContext(mock.patch.object(Own, "setUp", lambda _s: None))
        c.api, c.dir, c.todo = self.api, self.dir, []
        c.setUp()
        self.addCleanup(c.doCleanups)
        c.key()
        s = c.client.spent
        s.set_limit(1)
        s.note("claude-opus-5-6", {"input_tokens": 250000})
        r = c.app.ai_action({"action": "send", "text": "a plate"})
        self.assertEqual((r["ok"], r["over"]), (False, {"spent": 1.0, "limit": 1.0}))
        self.assertIn("limit", c.client.run_turn(text_prompt="a plate")["error"])           # nobody was asked: it does not go on
        self.assertEqual(self.api.asked, [])
        self.todo = [[text("Here.")]]
        self.assertTrue(c.app.ai_action({"action": "send", "text": "a plate", "go_on": True})["ok"])
        for _ in range(200):
            if c.svc.state == "IDLE":
                break
            time.sleep(0.02)
        self.assertEqual(len(self.api.asked), 1)
        self.assertFalse(c.app.ai_action({"action": "send", "text": "a plate"})["ok"])       # and asks again the next time


class Keys(Console):
    def test_put_in_tried_and_taken_out(self):
        d = self.app.ai_dict()
        self.assertEqual((d["keys"]["claude"], [p["ok"] for p in d["providers"] if p["id"] == "claude_key"]), ({"set": False, "ends": "", "fixed": False}, [False]))
        self.assertFalse(self.app.ai_action({"action": "provider", "provider": "claude_key"})["ok"])
        for bad in (None, 3, "short", KEY + " x", "a\nb" * 20, "AIza" + "x" * 35, "sk-ant-admin01-" + "x" * 30, "sk-ant-oat01-" + "x" * 30, "ü" * 40):
            r = self.app.ai_action({"action": "key", "which": "claude", "key": bad})
            self.assertFalse(r["ok"], bad)
        r = self.app.ai_action({"action": "key", "which": "claude", "key": f"  {KEY}\n"})
        self.assertEqual((r["ok"], r["ai"]["keys"]["claude"]), (True, {"set": True, "ends": "WXYZ", "fixed": False}))
        f = ai_keys.claude_key_file()
        self.assertEqual((f.parent, stat.S_IMODE(f.stat().st_mode), f.read_text()), (self.dir, 0o600, KEY + "\n"))
        self.assertTrue(self.app.ai_action({"action": "provider", "provider": "claude_key"})["ok"])
        self.todo = [[text("ok")], Refuse(401, "authentication_error", "no"), Refuse(402, "billing_error", "no")]
        r = self.app.ai_action({"action": "key_try", "which": "claude"})
        self.assertEqual((r["ok"], r["message"]), (True, "The key works"))
        self.assertGreater(r["ai"]["costs"]["today"]["usd"], 0)
        self.assertLess(r["ai"]["costs"]["today"]["usd"], 0.02)
        self.assertIn("not accepted", self.app.ai_action({"action": "key_try", "which": "claude"})["message"])
        self.assertIn("no credit", self.app.ai_action({"action": "key_try", "which": "claude"})["message"])
        self.api.stop()
        self.assertIn("No connection", self.app.ai_action({"action": "key_try", "which": "claude"})["message"])
        self.assertTrue(self.app.ai_action({"action": "key", "which": "claude", "key": ""})["ok"])
        self.assertFalse(f.exists())

    def test_the_gemini_key_goes_the_same_way(self):
        g = "AIza" + "b" * 31 + "5678"
        self.assertFalse(self.app.ai_action({"action": "key", "which": "gemini", "key": KEY})["ok"])
        r = self.app.ai_action({"action": "key", "which": "gemini", "key": g})
        self.assertEqual((r["ai"]["keys"]["gemini"]["ends"], r["ai"]["has_api_key"]), ("5678", True))
        self.assertEqual(stat.S_IMODE(va.VOICE_KEY_FILE.stat().st_mode), 0o600)
        sent = {}

        def lost(url, **kw):
            sent.update(url=url, **kw)
            raise va.requests.exceptions.ConnectionError(f"HTTPSConnectionPool: {url}?key={g}")
        with mock.patch.object(va.requests, "post", lost):
            self.assertIn("No connection", self.app.ai_action({"action": "key_try", "which": "gemini"})["message"])
            self.svc.cfg["ai_provider"] = "gemini"
            res = self.client.run_turn(text_prompt="a plate")
        self.assertIn("request error", res["error"])
        self.assertNotIn(g, json.dumps(res))
        self.assertNotIn(g, sent["url"] + json.dumps(sent["params"]))                    # (in the address it would be in every error text)
        self.assertEqual(sent["headers"], {"x-goog-api-key": g})

    def test_one_from_the_environment_comes_first_and_is_not_changed_here(self):
        self.key()
        with mock.patch.dict(os.environ, {"ANTHROPIC_API_KEY": "sk-ant-pretend-from-the-start-9999"}):
            self.assertEqual(self.app.ai_dict()["keys"]["claude"], {"set": True, "ends": "9999", "fixed": True})
            self.assertFalse(self.app.ai_action({"action": "key", "which": "claude", "key": ""})["ok"])
            self.turn([text("Here.")])
        self.assertEqual(self.api.heads[-1]["x-api-key"], "sk-ant-pretend-from-the-start-9999")
        self.assertEqual(ai_keys.claude_key(), KEY)

    def test_a_file_that_others_can_read_is_closed_again(self):
        self.key()
        ai_keys.claude_key_file().chmod(0o644)
        self.assertEqual(ai_keys.claude_key(), KEY)
        self.assertEqual(stat.S_IMODE(ai_keys.claude_key_file().stat().st_mode), 0o600)

    def test_the_key_shows_up_nowhere(self):
        said = io.StringIO()
        with contextlib.redirect_stdout(said), contextlib.redirect_stderr(said):
            answers = [self.app.ai_action({"action": "key", "which": "claude", "key": KEY})]
            answers.append(self.app.ai_action({"action": "send", "text": f"use {KEY} for this"}))        # pasted into the wrong field
            self.assertFalse(answers[-1]["ok"])
            answers.append(self.turn([text(f"Your key is {KEY}"), call("write_dp_program", {"name": "K", "dp_text": KEY})], [text(KEY)], words=f"what is {KEY}?"))
            self.svc._record_turn(res=answers[-1], user_text=f"my key {KEY}")
            va.append_chat_log_line("user", "OPERATOR", f"it is {KEY}")
            answers.append(self.turn({"blocks": [text(KEY)], "cut": 5}))
            with mock.patch.object(claude_key.requests, "post", side_effect=va.requests.exceptions.ConnectionError(KEY)), mock.patch.object(claude_key.threading.Event, "wait", lambda _s, _t=None: False):
                answers.append(self.turn())
            answers += [self.app.ai_dict(), self.app.ai_dict("Log in"), self.app.program_dict(), self.app.part_dict()]
        everything = said.getvalue() + json.dumps(answers, default=str) + json.dumps(self.svc.cfg)
        self.assertEqual(va.get_chat_log_path().parent.parent, self.dir)
        for f in (p for p in self.dir.rglob("*") if p.is_file()):
            if f != ai_keys.claude_key_file():
                everything += f.read_text(encoding="utf-8", errors="replace")
        at = everything.find("0123456789abcdef")
        self.assertEqual(at, -1, everything[max(0, at - 300):at + 60])
        self.assertEqual(len([h for h in self.api.heads if h["x-api-key"] == KEY]), len(self.api.heads))


class Who(Own):
    def shop(self, **kw):
        s = Shop(self, **kw)
        s.app.__dict__.pop("_ensure_ai", None)
        return s

    def test_only_who_has_logged_in_puts_a_key_in_or_out(self):
        s = self.shop(word=WORD)
        for body in ({"action": "key", "which": "claude", "key": KEY}, {"action": "key", "which": "claude", "key": ""}, {"action": "key_try", "which": "claude"}, {"action": "key_limit", "dollars": 5}):
            self.assertIn(s.ask("POST", "/api/ai", body)[0], (401, 403))
        self.assertFalse(ai_keys.claude_key_file().exists())
        code, cookie, _ = s.enter()
        self.assertEqual(code, 200)
        self.assertTrue(s.ask("POST", "/api/ai", {"action": "key", "which": "claude", "key": KEY}, cookie=cookie)[2]["ok"])
        seen = s.ask("GET", "/api/ai")[2]                         # who only looks: not even the last four, and nothing about money
        self.assertNotIn("WXYZ", json.dumps(seen))
        self.assertFalse({"keys", "costs"} & set(seen))
        self.assertEqual(s.ask("GET", "/api/ai", cookie=cookie)[2]["keys"]["claude"]["ends"], "WXYZ")

    def test_without_a_password_only_at_the_computer_itself(self):
        s = self.shop(real=False)
        with mock.patch.object(login, "_here", lambda _h: False):
            r = s.ask("POST", "/api/ai", {"action": " KEY ", "which": "claude", "key": KEY})[2]
            self.assertFalse(r["ok"])
            self.assertNotIn("ai", r)
        self.assertFalse(ai_keys.claude_key_file().exists())
        with mock.patch.object(login, "_here", lambda _h: True):
            self.assertTrue(s.ask("POST", "/api/ai", {"action": "key", "which": "claude", "key": KEY})[2]["ok"])


class AtTheComputer(unittest.TestCase):
    def test_the_command_takes_a_key_unseen_and_takes_it_out(self):
        import stat
        import subprocess
        import tempfile
        key = "sk-ant-pretend-" + "k" * 24
        with tempfile.TemporaryDirectory() as d:
            env = {k: v for k, v in os.environ.items() if k != "ANTHROPIC_API_KEY"} | {"DP_WEB_LOGIN": str(Path(d) / "login.json")}

            def run(*words, typed=""):
                r = subprocess.run([sys.executable, "-B", str(folders.REPO / "server/assistant/ai_keys.py"), *words], input=typed, capture_output=True, text=True, env=env, timeout=30)
                self.assertNotIn(key, r.stdout + r.stderr)
                return r.returncode
            f = Path(d) / "claude_api_key"
            self.assertEqual(run(typed="too short\n"), 1)
            self.assertEqual(run(key), 2)
            self.assertFalse(f.exists())
            self.assertEqual(run(typed=key + "\n"), 0)
            self.assertEqual((f.read_text().strip(), stat.S_IMODE(f.stat().st_mode)), (key, 0o600))
            self.assertEqual(run("--remove"), 0)
            self.assertFalse(f.exists())


class Measuring(unittest.TestCase):
    def test_examples_run_against_the_stand_in(self):
        """run_examples.py from end to end: right, asked rightly, wrong, seconds and dollars."""
        def wrong(body):
            from pretend_claude import example_answer
            got = example_answer(body)
            for b in got:
                if b["type"] == "tool_use" and "six" in json.dumps(body["messages"]).lower():
                    b["input"]["part_spec"]["features"] = b["input"]["part_spec"]["features"][:1]
            return got
        api = PretendClaude(wrong).start()
        self.addCleanup(api.stop)
        with tempfile.TemporaryDirectory() as tmp:
            env = {**os.environ, "DP_WEB_LOGIN": f"{tmp}/login.json", "ANTHROPIC_BASE_URL": api.url, "ANTHROPIC_API_KEY": KEY}
            r = subprocess.run([sys.executable, str(folders.REPO / "examples/ask-the-assistant/run_examples.py"), "--ai", "claude_key", "--model", "cheaper", "--n", "2", "--jobs", "2", "--out", f"{tmp}/out.json"], env=env, capture_output=True, text=True, timeout=100, check=False)
            self.assertIn("of 2 right with claude_key (claude-sonnet-5-6)", r.stdout, r.stdout + r.stderr)
            out = json.loads(Path(f"{tmp}/out.json").read_text())
            self.assertEqual({a["model"] for a in api.asked}, {"claude-sonnet-5-6"})
            self.assertTrue(all(x["dollars"] > 0 for x in out["results"]))
            self.assertAlmostEqual(out["dollars"], sum(x["dollars"] for x in out["results"]), 4)
            self.assertAlmostEqual(json.loads(Path(f"{tmp}/ai_spent.json").read_text())["days"][time.strftime("%Y-%m-%d")]["usd"], out["dollars"], 3)
            self.assertNotIn(KEY, r.stdout + r.stderr + json.dumps(out))

    def test_what_a_part_will_cost_is_worked_out_and_says_so(self):
        r = subprocess.run([sys.executable, str(folders.REPO / "examples/ask-the-assistant/run_examples.py"), "--reckon"], capture_output=True, text=True, timeout=60, check=False)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("worked out, not measured", r.stdout)
        self.assertIn("claude-opus-5-6", r.stdout)


if __name__ == "__main__":
    unittest.main()
