"""Dictation: what is said into the microphone comes back in words while it is said. Gemini's live transcription, which only listens; the shop's own Gemini key.

  d = Dictation(key, on_text)     begins at once, in threads of its own: feed() never waits
  d.feed(pcm)                     16 kHz, 16 bit, one channel, as the recorder gives it
  d.finish()                      -> (all that was said, ""), or ("", why not)

A word can still change while more is said (on_text always gets the whole text); what finish() gives is final."""
from __future__ import annotations

import base64
import json
import queue
import socket
import threading
import time
from typing import Any, Callable

import ai_keys
import voice_assistant as va

MODELS = ("gemini-transcribe-live-1", "gemini-3.5-transcribe-live")
QUIET = b"\0" * 16000        # half a second, so that the last word is over
READY_S, LAST_S, NEWS_S = 6.0, 3.0, 1.2


class Dictation:
    def __init__(self, key: str, on_text: Callable[[str], None], *, open_link: Callable[[str], Any] | None = None):
        self._key, self._on_text, self._open = key, on_text, open_link or va._SimpleTlsWebSocket
        self._sound: queue.Queue[bytes | None] = queue.Queue()
        self._news = threading.Condition()
        self._done, self._now, self._heard_at = "", "", 0.0       # what is final, what may still change, when something last came
        self._ready, self._over, self.wrong = False, False, ""
        self._closing, self._ended, self._settled, self._broke = False, False, False, False      # we closed it; all the sound is sent; the words after that came; it went away in the middle
        self._ws: Any = None
        threading.Thread(target=self._run, daemon=True).start()

    def text(self) -> str:
        return " ".join(f"{self._done} {self._now}".split())

    def feed(self, pcm: bytes) -> None:
        self._sound.put(pcm)

    def finish(self) -> tuple[str, str]:
        self._sound.put(QUIET)
        self._sound.put(None)
        with self._news:
            self._news.wait_for(lambda: self._ready or self._over, READY_S)
            end, self._heard_at = time.monotonic() + LAST_S, time.monotonic()
            # the last words are on their way: until nothing can change any more and nothing new came for a moment
            while not self._over and not self._settled and (left := end - time.monotonic()) > 0 and (self._now or not self._done or time.monotonic() - self._heard_at < NEWS_S):
                self._news.wait(min(left, 0.1))
            broke = self._broke
        self.close()
        said = self.text()
        if broke:                                          # half a sentence is worse than none: what was recorded has all of it
            return "", self.wrong or "The dictation broke off"
        return (said, "") if said else ("", self.wrong or ("" if self._ready else "The dictation did not begin"))

    def close(self) -> None:
        """Never waits: a link that takes nothing any more (the network is gone) holds up whoever still sends."""
        self._closing = self._over = True
        self._sound.put(None)
        ws = self._ws
        if ws is not None:
            try:
                ws.sock.shutdown(socket.SHUT_RDWR)
            except (AttributeError, OSError, ValueError):
                pass
            threading.Thread(target=ws.close, daemon=True).start()

    def _link(self, model: str) -> Any:
        ws = self._open(f"wss://{va.LIVE_WS_HOST}{va.LIVE_WS_PATH}?key={self._key}")
        ws.send_text(json.dumps({"setup": {"model": f"models/{model}", "generationConfig": {"responseModalities": ["TEXT"]}, "inputAudioTranscription": {}}}))
        while (m := ws.recv_text()) is not None:
            if "setupComplete" in json.loads(m):
                return ws
        raise ConnectionError(f"{model} is not to be had")

    def _run(self) -> None:
        for model in MODELS:
            if self._over:
                return
            try:
                self._ws = self._link(model)
                break
            except Exception as exc:  # noqa: BLE001  whatever it is, the recording is still there to be written down as a whole
                self.wrong = ai_keys.hide(f"No live dictation: {exc}")[:200]
        with self._news:
            self._ready = self._ws is not None
            self._over = self._over or not self._ready
            self._news.notify_all()
        if self._over:
            if self._ws is not None:
                self.close()
            return
        self.wrong = ""
        threading.Thread(target=self._send, daemon=True).start()
        try:
            while not self._over and (m := self._ws.recv_text()) is not None:
                self._take(json.loads(m))
        except Exception as exc:  # noqa: BLE001
            if not self._over:
                self.wrong = ai_keys.hide(f"The dictation broke off: {exc}")[:200]
        with self._news:
            self._broke = not self._closing and (not self._ended or bool(self._now))
            self._over = True
            self._news.notify_all()

    def _send(self) -> None:
        try:
            while (pcm := self._sound.get()) is not None:
                self._ws.send_text(json.dumps({"realtimeInput": {"audio": {"mimeType": "audio/pcm;rate=16000", "data": base64.b64encode(pcm).decode("ascii")}}}))
            if not self._over:
                self._ended = True
                self._ws.send_text(json.dumps({"realtimeInput": {"audioStreamEnd": True}}))
        except Exception:  # noqa: BLE001  the reading side says what is wrong
            pass

    def _take(self, msg: dict) -> None:
        sc = msg.get("serverContent") or {}
        now, done = (sc.get("interimInputTranscription") or {}).get("text"), (sc.get("inputTranscription") or {}).get("text")
        if now is None and done is None:
            return
        with self._news:
            if done is not None:
                self._done, self._now = f"{self._done} {done}", ""
                self._settled = self._ended
            else:
                self._now = str(now)
            self._heard_at = time.monotonic()
            self._news.notify_all()
        self._on_text(self.text())
