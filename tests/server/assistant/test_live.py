"""What the page sees while the assistant hears and makes something: dictation.py with a stand-in for Gemini's link, live_words.py, and ai_now() of the service."""
import json
import queue
import sys
import threading
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import dictation  # noqa: E402
import live_words  # noqa: E402
import voice_assistant as va  # noqa: E402


class Link:
    """Says ready, then a word for each piece of sound, and the final text when the sound ends."""

    def __init__(self, _url, words=("Make", "Make a", "Make a plate"), final="Make a plate.", ready=True):
        self.words, self.final, self.out, self.sent = list(words), final, queue.Queue(), []
        self.ready = ready

    def send_text(self, t):
        m = json.loads(t)
        self.sent.append(m)
        if "setup" in m:
            self.out.put(json.dumps({"setupComplete": {}}) if self.ready else None)
        elif "audio" in m["realtimeInput"] and self.words:
            self.out.put(json.dumps({"serverContent": {"interimInputTranscription": {"text": self.words.pop(0)}}}))
        elif "audioStreamEnd" in m["realtimeInput"] and self.final:
            self.out.put(json.dumps({"serverContent": {"inputTranscription": {"text": self.final}}}))

    def recv_text(self):
        return self.out.get(timeout=5)

    def close(self):
        self.out.put(None)


class DictationTests(unittest.TestCase):
    def test_words_come_while_they_are_said_and_the_last_text_counts(self):
        seen = []
        d = dictation.Dictation("k", seen.append, open_link=Link)
        for _ in range(3):
            d.feed(b"\0" * 3200)
        self.assertEqual(d.finish(), ("Make a plate.", ""))
        self.assertEqual(seen[0], "Make")
        self.assertEqual(seen[-1], "Make a plate.")

    def test_a_second_sentence_follows_the_first(self):
        d = dictation.Dictation("k", lambda _t: None, open_link=lambda u: Link(u, words=(), final=""))
        d._take({"serverContent": {"inputTranscription": {"text": "One."}}})
        d._take({"serverContent": {"interimInputTranscription": {"text": "Two"}}})
        self.assertEqual(d.text(), "One. Two")
        d.close()

    def test_without_a_link_it_says_why_and_never_shows_the_key(self):
        def none(url):
            raise OSError(f"no way to {url}")
        said, why = dictation.Dictation("AIza" + "x" * 30, lambda _t: None, open_link=none).finish()
        self.assertEqual(said, "")
        self.assertIn("No live dictation", why)
        self.assertNotIn("AIza", why)


    def test_a_link_that_breaks_off_gives_no_half_sentence(self):
        class Breaks(Link):
            def send_text(self, t):
                super().send_text(t)
                if not self.words:
                    self.out.put(None)
        d = dictation.Dictation("k", lambda _t: None, open_link=lambda u: Breaks(u, words=("Make a plate",), final=""))
        d.feed(b"\0" * 3200)
        said, why = d.finish()
        self.assertEqual(said, "")
        self.assertIn("broke off", why)

    def test_a_network_that_takes_nothing_holds_nobody_up(self):
        held = threading.Event()

        class Stuck(Link):
            def send_text(self, t):
                if "setup" not in t:
                    held.wait(20)
                super().send_text(t)

            def close(self):
                held.wait(20)
        self.addCleanup(held.set)
        d = dictation.Dictation("k", lambda _t: None, open_link=lambda u: Stuck(u))
        d.feed(b"\0" * 3200)
        t0 = time.monotonic()
        d.finish()
        self.assertLess(time.monotonic() - t0, 5)

    def test_words_that_come_late_are_waited_for(self):
        d = dictation.Dictation("k", lambda _t: None, open_link=lambda u: Link(u, words=(), final=""))
        threading.Timer(1.6, lambda: d._take({"serverContent": {"inputTranscription": {"text": "Late."}}})).start()
        self.assertEqual(d.finish(), ("Late.", ""))


class ServiceTests(unittest.TestCase):
    """start_dictation() and stop_dictation(), with a stand-in microphone"""

    def setUp(self):
        test = self

        class Mic:
            is_recording, last_error, loud = False, "", 0.3

            def start(self, on_chunk=None, on_level=None, on_error=None):
                self.is_recording = True
                on_level(self.loud)
                on_chunk(b"\0" * 3200)
                return True

            def stop(self):
                self.is_recording = False
                return b"RIFF"
        self.events, self.link, self.mic = [], Link, Mic()
        for obj, name, new in ((va, "resolve_gemini_api_key", lambda: "k"), (va, "_SimpleTlsWebSocket", lambda u: test.link(u))):
            self.addCleanup(setattr, obj, name, getattr(obj, name))
            setattr(obj, name, new)
        s = self.svc = va.VoiceAssistantService.__new__(va.VoiceAssistantService)
        s._lock, s.state, s.recorder, s.cfg, s._dictation = va.threading.RLock(), "IDLE", self.mic, {}, None
        s._rec_owner, s._talk_id = None, 0
        s.on_event = self.events.append

    def test_from_the_microphone_to_the_words(self):
        self.assertEqual(self.svc.start_dictation(), (True, "Listening"))
        self.assertEqual(self.svc.state, "REC")
        self.assertEqual(self.svc.start_dictation()[0], False)             # one at a time
        self.assertEqual(self.svc.stop_dictation(), ("Make a plate.", ""))
        self.assertEqual(self.svc.state, "IDLE")
        self.assertIn("Make a plate.", [e.get("text") for e in self.events if e["kind"] == "heard"])
        self.assertEqual(self.svc.stop_dictation(), ("", "Nothing was recorded"))

    def test_a_microphone_that_is_off_is_named(self):
        self.mic.loud, self.link = 0.001, lambda u: Link(u, words=(), final="")
        self.svc.start_dictation()
        said, why = self.svc.stop_dictation()
        self.assertEqual(said, "")
        self.assertIn("hears nothing", why)

    def test_who_ends_late_does_not_end_the_next_one(self):
        self.svc.start_dictation()
        first = self.svc._dictation
        self.svc.cancel_current()
        self.svc.start_dictation()
        self.svc._rec_over(first)                      # the first page's answer comes only now
        self.assertEqual(self.svc.state, "REC")
        self.assertEqual(self.svc.stop_dictation(first.id), ("", "That was ended on another page"))
        self.assertEqual(self.svc.stop_dictation(self.svc.talk_id)[0], "Make a plate.")

    def test_what_the_live_link_missed_is_written_down_from_the_recording(self):
        import claude_client
        self.addCleanup(setattr, claude_client, "hear", claude_client.hear)
        claude_client.hear = lambda wav, key, model: ("a plate, 4 by 3", "")
        self.link = lambda u: Link(u, words=(), final="")
        self.svc.start_dictation()
        self.assertEqual(self.svc.stop_dictation(), ("a plate, 4 by 3", ""))

    def test_cancel_leaves_nothing_behind(self):
        self.svc.start_dictation()
        self.assertTrue(self.svc.cancel_current())
        self.assertEqual((self.svc.state, self.svc._dictation, self.mic.is_recording), ("IDLE", None, False))


class WordsTests(unittest.TestCase):
    SPEC = {"units": "inch", "stock": {"x": 4.5, "y": 4.5, "z": 0.5}, "features": [
        {"type": "ring", "outer": 2.75, "inner": 2.375, "depth": 0.13}, {"type": "hole", "at": [[1, 1]], "dia": 0.625, "depth": "through"},
        {"type": "bolt_circle", "circle_dia": 3.625, "count": 8, "dia": 0.1875, "depth": "through", "csink": {"dia": 0.3}}]}

    def test_only_what_is_finished_is_told(self):
        full = json.dumps({"calls": [{"tool": "generate_cad_and_cam_part", "args": {"part_spec": self.SPEC}}], "reply": "Making \"P\", \u00d8 5", "done": True})
        end = live_words.answer(full)
        self.assertEqual(end["lines"], ["Block, 4.5 x 4.5 x 0.5 in", "Round groove, 2.375 to 2.75 in, 0.13 deep", "Hole, 0.625 in, through", "8 holes, 0.1875 in, on a circle of 3.625, through, countersunk"])
        self.assertEqual(end["reply"], 'Making "P", \u00d8 5')
        for i in range(len(full)):
            got = live_words.answer(full[:i])
            self.assertEqual(got["lines"], end["lines"][:len(got["lines"])])       # never a number that is only half there
            self.assertTrue(end["reply"].startswith(got["reply"]), got)

    def test_every_kind_of_feature_and_nonsense_too(self):
        for f in ({"type": "hole", "at": [[1, 1], [2, 2]], "dia": 0.25}, {"type": "pocket", "size": [1, 2], "depth": 0.2}, {"type": "slot", "width": 0.25, "depth": 0.1}, {"type": "step", "sides": ["left"], "width": 1, "depth": 0.1},
                  {"type": "outside", "dia": 3, "depth": 0.2}, {"type": "outside", "size": [3, 2]}, {"type": "face", "depth": 0.02}, {"type": "engrave", "text": "PN 10"}, {"type": "hole", "at": None, "dia": "a"}, {"type": "new_thing"}, {}):
            self.assertIsInstance(live_words.feature(f, "in"), str)
        for raw in ("", "{", "]", '{"calls": 5}', '{"calls": [5, {}]}', '{"calls": [{"tool": "model_part", "args": 3}]}'):
            live_words.answer(raw)

    def test_a_script_is_counted(self):
        raw = json.dumps({"calls": [{"tool": "model_part", "args": {"python": "side = 4.5  # Cover, length\n\npart = Box(side, side, 1)\ndepth = 0.07"}}]})
        lines = live_words.answer(raw[:raw.index("0.07") + 4])["lines"]         # (the last size may still go on: 0.077)
        self.assertEqual(lines, ["Cover, length: 4.5", "Drawing the part, 3 lines so far"])


if __name__ == "__main__":
    unittest.main()
