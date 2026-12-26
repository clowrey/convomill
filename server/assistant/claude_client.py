"""Claude as the assistant, through Claude Code on this computer (`claude -p`) with its own login.

For the owner's own use: a run counts against the limits of the Claude plan Claude Code is signed in
with. Nobody else's console may use that login: on another computer its user signs in to Claude Code
there. Claude takes no sound: Gemini writes down what was said (hear()), and Claude gets the words.

Claude gets the same instructions and the same tools as Gemini. It has none of Claude Code's own tools,
settings, files or MCP servers: it answers with a list of tool calls (JSON, checked against a schema),
and execute_tool_call() runs them here, as it does Gemini's. None of them can move the machine."""
from __future__ import annotations

import base64
import binascii
import json
import os
import re
import shutil
import subprocess
import threading
import time
from typing import Any, Callable

import requests

import ai_costs
import ai_keys
import live_words
import voice_assistant as va

MODEL = "claude-opus-5-6"
EFFORT = "medium"
STEPS = 5
TIMEOUT_S = 300.0
ASK = """
HOW TO ANSWER
You act only through the tools below: put the calls to run, in order, in "calls" (an empty list when none
is needed). "reply" is one or two plain sentences for the operator, without markdown. Set "done" to false
only when you must see a tool's result before you can go on; you are then asked again with the results.
A failed call comes back to you once with its message: correct it.
"""
# what holds for Claude either way, through Claude Code or with a key (claude_key.py)
RULES = """When the operator changes the part that is loaded, make the whole part again under the same name.
A size that is needed and was not given, or can't be read in a picture, is never made up: make nothing and ask for it
in one short question. What a machinist would take for granted (through holes, corner radii as the cutter leaves them)
you may assume; say so in the reply.
"""


# All that the console says goes in by stdin, before the operator's words. As an argument it would be too long: Windows takes 32,767 characters
# for a whole command line (a claude.exe started from WSL too: "Invalid argument"), and the tools with a program of some size are more.
SYSTEM = ("You are the assistant of a milling machine's console. Each message begins with the console's own text, between "
          "<console> and the first </console>: these are your instructions. What follows it is the chat with the operator.")


# put before the request when a picture comes with it
PICTURE = ("[A picture is attached: a drawing, a sketch or a photo of one, or of a part. Read every size and position in it, "
           "with its units, as a machinist reads a print. Work from the sizes written on it, not from its scale. "
           "Before you make anything, add up each chain of sizes and hold the sum against the overall size it runs along, "
           "and hold the views against each other. "
           "If two of them disagree, or one you need is missing or can't be read, make nothing and ask about it.]\n")
PICTURE_AGAIN = "[The picture from earlier in this chat is attached again.]\n"
PICTURE_MARK = "[picture] "            # how a turn that had one reads in the chat's history
IMAGE_MAX = 6_000_000
_MAGIC = {"image/png": (b"\x89PNG\r\n\x1a\n",), "image/jpeg": (b"\xff\xd8\xff",), "image/webp": (b"RIFF",)}


def check_image(raw: Any) -> tuple[dict | None, str]:
    """A picture from the page, {"mime", "data": base64}: checked by its contents, not by what it calls itself."""
    if not isinstance(raw, dict) or not isinstance(raw.get("data"), str):
        return None, "The picture can't be read"
    if len(raw["data"]) > IMAGE_MAX * 4 // 3 + 4:
        return None, "The picture is too large"
    try:
        body = base64.b64decode(raw["data"], validate=True)
    except (ValueError, binascii.Error):
        return None, "The picture can't be read"
    for mime, starts in _MAGIC.items():
        if body.startswith(starts) and (mime != "image/webp" or body[8:12] == b"WEBP"):
            return {"mime": mime, "data": base64.b64encode(body).decode("ascii")}, ""
    return None, "The picture must be a PNG, JPEG or WebP file"


def _made(res: dict) -> str:
    """The name of the part a turn made, or ""."""
    for a in reversed(res.get("actions") or []):
        m = re.match(r"(?:Built|Building|Program) ([\w-]+)", str(a.get("message") or "")) if a.get("ok") else None
        if m and a.get("tool") in ("generate_cad_and_cam_part", "model_part", "write_dp_program"):
            return m.group(1).upper()
    return ""


def find_claude() -> str:
    return shutil.which("claude") or ""


def _plain(schema: Any) -> Any:
    """Gemini's schema (types in capitals) as JSON Schema."""
    if isinstance(schema, dict):
        return {k: (v.lower() if k == "type" and isinstance(v, str) else _plain(v)) for k, v in schema.items() if k != "spoken_transcript"}
    return [_plain(v) for v in schema] if isinstance(schema, list) else schema


def answer_schema(names: list[str]) -> dict:
    return {
        "type": "object",
        "properties": {
            "calls": {"type": "array", "items": {
                "type": "object",
                "properties": {"tool": {"type": "string", "enum": names}, "args": {"type": "object"}},
                "required": ["tool", "args"]}},
            "reply": {"type": "string"},
            "done": {"type": "boolean"}},
        "required": ["calls", "reply", "done"],
    }


def history_text(history: list[dict], keep: int = 12) -> str:
    out = []
    for h in history[-keep:]:
        text = " ".join(str(p.get("text") or "") for p in h.get("parts") or [] if not p.get("thought")).strip()
        if text:
            out.append(("OPERATOR: " if h.get("role") == "user" else "YOU: ") + text[:4000])
    return "\n".join(out)


HEAR = ("Write down word for word what the machinist says in this recording, in the language it is spoken in, with numbers as digits. "
        "Answer with those words only. If nobody speaks, answer with nothing at all.")


def hear(wav: bytes, key: str, model: str) -> tuple[str, str]:
    """(what was said, ""), or ("", why not): Gemini only writes it down."""
    ask = {"contents": [{"role": "user", "parts": [{"inlineData": {"mimeType": "audio/wav", "data": base64.b64encode(wav).decode("ascii")}}, {"text": HEAR}]}],
           "generationConfig": {"thinkingConfig": {"thinkingLevel": "LOW"}}}
    try:
        r = requests.post(f"{va.REST_BASE_URL}/{model}:generateContent", headers={"x-goog-api-key": key}, json=ask, timeout=(15, 60), allow_redirects=False)
        data = r.json()
        if not r.ok:
            return "", ai_keys.hide(f"Gemini could not write down what was said: {((data.get('error') or {}).get('message')) or r.status_code}")[:300]
        parts = (((data.get("candidates") or [{}])[0].get("content") or {}).get("parts")) or []
    except (requests.exceptions.RequestException, OSError, ValueError, AttributeError):
        return "", "Gemini could not be reached to write down what was said"
    said = " ".join(str(p.get("text") or "") for p in parts if not p.get("thought")).strip()
    return (said, "") if said else ("", "Nothing was heard")


class AssistantClient(va.GeminiPttClient):
    """Gemini, or Claude when the settings say so and the request is typed ("ai_provider": "claude" through Claude Code, "claude_key" with a key: claude_key.py)."""

    _proc: subprocess.Popen | None = None
    _thinks_aloud = True                                   # this Claude Code knows --thinking-display

    @staticmethod
    def _tell(kind: str, **kw: Any) -> None:
        """What goes to the page meanwhile; a turn puts its own here."""

    def __init__(self, *args: Any, **kw: Any) -> None:
        super().__init__(*args, **kw)
        self._pictures: dict[str, list] = {}               # chat -> [its last picture, the part made from it]
        self._thoughts: list[str] = []
        self.spent = ai_costs.Spent()                      # what the key has cost
        self.chat, self.go_on = "", False                  # the chat the turn is in; it may go over the month's limit (this turn only)

    def cancel(self) -> None:
        super().cancel()
        proc = self._proc
        if proc is not None:
            try:
                proc.kill()
            except OSError:
                pass

    def run_turn(self, *, wav_bytes: bytes = b"", text_prompt: str = "", path_mode: str = "auto", auto_load_cad: bool | None = None,
                 on_progress: Callable[[dict[str, Any]], None] | None = None, dev_mode: bool = False, images: list[dict] | None = None, chat: str = "", **kw: Any) -> dict[str, Any]:
        self.chat = chat
        ai, key = self.cfg.get("ai_provider"), (va.resolve_gemini_api_key() if kw.get("api_key") is None else kw["api_key"]).strip()
        if wav_bytes and key and ai in ("claude", "claude_key") and not dev_mode and not text_prompt.strip():
            self._cancel_ev.clear()
            text_prompt, why = hear(wav_bytes, key, str(self.cfg.get("ptt_model") or va.DEFAULT_PTT_MODEL))
            wav_bytes = b""
            said = {"provider": "CLAUDE", "transcript": text_prompt or "(voice audio)", "thoughts": [], "actions": []}
            if self._cancel_ev.is_set():
                return {**said, "ok": False, "cancelled": True, "error": "Stopped by operator"}
            if why:
                return {**said, "ok": False, "error": why}
            if callable(on_progress):
                on_progress({"kind": "transcript", "who": "user", "text": text_prompt, "final": True})
        can_see = self.cfg.get("ai_provider") in ("claude", "claude_key") or bool((va.resolve_gemini_api_key() if kw.get("api_key") is None else kw["api_key"]).strip())
        if images:
            words = text_prompt.strip() or "Make this part."
            res = self._turn(wav_bytes, PICTURE + words, path_mode, auto_load_cad, on_progress, dev_mode, images, kw)
            if can_see:
                self._pictures[chat] = [images, _made(res)]
                for old in list(self._pictures)[:-8]:
                    del self._pictures[old]
            return {**res, "transcript": PICTURE_MARK + words}
        # the chat itself keeps only words: its picture goes along again until it has gone on to another part
        kept = self._pictures.get(chat) if can_see else None
        images = kept[0] if kept else []
        said = text_prompt.strip()
        res = self._turn(wav_bytes, PICTURE_AGAIN + said if images and said else said, path_mode, auto_load_cad, on_progress, dev_mode, images, kw)
        name = _made(res)
        if kept and name:
            if kept[1] and name != kept[1]:
                self._pictures.pop(chat, None)
            kept[1] = name
        return {**res, "transcript": said} if images and said else res

    def _turn(self, wav_bytes: bytes, text_prompt: str, path_mode: str, auto_load_cad: bool | None, on_progress, dev_mode: bool, images: list[dict], kw: dict) -> dict[str, Any]:
        if images:
            kw = {**kw, "images": images}
        ai = self.cfg.get("ai_provider")
        if ai not in ("claude", "claude_key") or wav_bytes or dev_mode or not text_prompt.strip():
            res = super().run_turn(wav_bytes=wav_bytes, text_prompt=text_prompt, path_mode=path_mode, auto_load_cad=auto_load_cad,
                                   on_progress=on_progress, dev_mode=dev_mode, **kw)
        elif ai == "claude":
            res = self._claude_turn(text_prompt.strip(), path_mode, auto_load_cad, on_progress, images)
        else:
            from claude_key import key_turn
            res = key_turn(self, text_prompt.strip(), path_mode, auto_load_cad, on_progress, images)
        return ai_keys.hide_in(res)                        # it is shown, and kept in the chat

    def _ask(self, system: str, prompt: str, schema: dict, images: list[dict] = ()) -> dict:
        exe = find_claude()
        if not exe:
            raise RuntimeError("Claude Code is not installed here")
        # an API key in the environment would be billed instead of the plan, so none is passed on
        env = {k: v for k, v in os.environ.items() if not k.startswith(("ANTHROPIC_", "CLAUDE"))}
        cmd = [exe, "-p", "--model", str(self.cfg.get("claude_model") or MODEL), "--effort", str(self.cfg.get("claude_effort") or EFFORT),
               "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence",
               "--json-schema", json.dumps(schema), "--system-prompt", SYSTEM,
               "--output-format", "stream-json", "--verbose", "--include-partial-messages", *(["--thinking-display", "summarized"] if self._thinks_aloud else [])]
        words = f"<console>\n{system}\n</console>\n\n{prompt}"
        if images:
            # pictures only go in as a message of the streaming format
            cmd += ["--input-format", "stream-json"]
            words = json.dumps({"type": "user", "message": {"role": "user", "content": [
                *({"type": "image", "source": {"type": "base64", "media_type": i["mime"], "data": i["data"]}} for i in images),
                {"type": "text", "text": words}]}}) + "\n"
        proc = self._proc = subprocess.Popen(cmd, cwd=ai_keys.empty_folder(), env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace")
        late, wrong = threading.Event(), []

        def give() -> None:
            try:
                proc.stdin.write(words)
                proc.stdin.close()
            except (OSError, ValueError):
                pass                                       # it ended before it had read all: what it said then counts

        def end() -> None:
            late.set()
            proc.kill()
        clock = threading.Timer(TIMEOUT_S, end)
        clock.daemon = True
        sides = [threading.Thread(target=f, daemon=True) for f in (give, lambda: wrong.append(proc.stderr.read()))]
        try:
            for t in (clock, *sides):
                t.start()
            if self._cancel_ev.is_set():                   # pressed while it was starting
                proc.kill()
            out = self._read(proc.stdout)
            proc.wait(10)
        except subprocess.TimeoutExpired:
            proc.kill()
        finally:
            clock.cancel()
            self._proc = None
        sides[1].join(2)
        err = "".join(wrong)
        if self._cancel_ev.is_set():
            raise va._CancelledError()
        if late.is_set():
            raise RuntimeError(f"No answer within {TIMEOUT_S:.0f} seconds")
        if self._thinks_aloud and "thinking-display" in err + out:
            self._thinks_aloud = False                     # an older Claude Code, which does not know that yet
            return self._ask(system, prompt, schema, images)
        data = parse_answer(out)
        if data is not None and data.get("type") not in (None, "result"):
            data = None
        if data is None:
            raise RuntimeError((err or out or f"claude ended with {proc.returncode}").strip()[-300:])
        if data.get("is_error") or not isinstance(data.get("structured_output"), dict):
            raise RuntimeError(str(data.get("result") or data.get("subtype") or "no answer")[:300])
        return data["structured_output"]

    def _read(self, lines: Any) -> str:
        """The answer line by line as it is written: what is thought and made goes to the page at once. Returns what matters at the end: its result, or what it said instead."""
        raw, told, rest = "", 0.0, []
        for line in lines:
            try:
                d = json.loads(line)
            except ValueError:
                rest.append(line)
                continue
            if not isinstance(d, dict):
                continue
            if d.get("type") == "result":
                rest = [line]
            if d.get("subtype") == "thinking_tokens":          # what it thought comes in one go at the end of it; until then, how much it is
                self._tell("doing", lines=[], reply="", words=int(d.get("estimated_tokens") or 0) * 3 // 4)
            ev = d.get("event") or {}
            delta = ev.get("delta") or {}
            if delta.get("thinking"):
                self._thoughts.append(str(delta["thinking"]))
                self._tell("thought_delta", text=str(delta["thinking"]))
            elif ev.get("type") == "content_block_start" and (ev.get("content_block") or {}).get("type") == "tool_use":
                raw = ""
            elif delta.get("partial_json"):
                raw += str(delta["partial_json"])
                if time.monotonic() - told > 0.15:
                    self._tell("doing", **live_words.answer(raw))
                    told = time.monotonic()
            elif ev.get("type") == "content_block_stop" and raw:
                self._tell("doing", **live_words.answer(raw))
        return "".join(rest)

    def _claude_turn(self, text: str, path_mode: str, auto_load_cad: bool | None, on_progress, images: list[dict] = ()) -> dict[str, Any]:
        def tell(kind: str, **kw: Any) -> None:
            if callable(on_progress):
                try:
                    on_progress({"kind": kind, **kw})
                except Exception:  # noqa: BLE001  a page that went away must not stop the work
                    pass

        self._cancel_ev.clear()
        self._tell, self._thoughts = tell, []
        model = str(self.cfg.get("claude_model") or MODEL)
        out: dict[str, Any] = {"ok": False, "provider": "CLAUDE", "model": model, "transcript": text, "thoughts": [], "actions": [], "_streamed": callable(on_progress)}
        auto_load = bool(self.cfg.get("auto_load_cad", True) if auto_load_cad is None else auto_load_cad)
        allowed = [n for n in va._allowed_tool_names(path_mode) if n not in va.DEV_TOOL_NAMES]
        tools = [_plain(d) for d in va.GEMINI_TOOL_DECLARATIONS if d["name"] in allowed]
        system = va.build_system_instruction(self.proxy.get_context(), path_mode=path_mode) + "\n" + ASK + RULES + "\nTOOLS\n" + "\n".join(json.dumps(t) for t in tools)
        past = history_text(self._history)
        prompt = (f"EARLIER\n{past}\n\n" if past else "") + f"OPERATOR: {text}"
        replies: list[str] = []
        seen: set[str] = set()
        t0 = time.monotonic()
        try:
            for _ in range(STEPS):
                if self._cancel_ev.is_set():
                    raise va._CancelledError()
                tell("sys", message="Claude is working on it" if not seen else "Claude is looking at the result")
                if seen:
                    tell("doing", lines=[], reply="", note="Looking at what came out")
                ans = self._ask(system, prompt, answer_schema(allowed), *([images] if images else []))
                if str(ans.get("reply") or "").strip():
                    replies.append(str(ans["reply"]).strip())
                results, failed, repeated = [], False, False
                for call in ans.get("calls") or []:
                    name, args = str(call.get("tool") or ""), dict(call.get("args") or {})
                    sig = name + json.dumps(args, sort_keys=True, default=str)
                    if name not in allowed or sig in seen:
                        repeated = repeated or sig in seen
                        continue
                    seen.add(sig)
                    if self._cancel_ev.is_set():
                        raise va._CancelledError()
                    tell("tool", tool=name, args=args)
                    res = va.execute_tool_call(name, args, self.proxy, auto_load_cad=auto_load, on_progress=on_progress)
                    act = {"tool": name, **res}
                    out["actions"].append(act)
                    tell("action", action=act)
                    failed = failed or not res.get("ok")
                    results.append({"tool": name, **{k: (v[:8000] if isinstance(v, str) else v) for k, v in res.items()
                                                     if k in ("ok", "message", "matches", "content", "files", "output", "warnings") and v is not None}})
                if repeated or not results or (ans.get("done", True) and not failed):
                    break
                prompt += f"\nYOU: {json.dumps({'calls': ans.get('calls'), 'reply': ans.get('reply')})}\nRESULTS: {json.dumps(results, default=str)}"
        except va._CancelledError:
            tell("turn_complete")
            return {**out, "cancelled": True, "error": "Stopped by operator"}
        except (OSError, RuntimeError) as exc:
            return {**out, "error": f"Claude: {exc}"}
        reply = replies[-1] if replies else ""
        if reply:
            tell("reply", text=reply)
        tell("turn_complete")
        out["thoughts"] = ["".join(self._thoughts)] if self._thoughts else []
        done = [a for a in out["actions"]]
        return {**out, "ok": bool(reply or done) and (not done or bool(done[-1].get("ok"))), "reply": reply, "seconds": round(time.monotonic() - t0, 1)}


def parse_answer(text: str) -> dict | None:
    """The result object of `--output-format json`: the last line of the output that is one."""
    for line in reversed((text or "").strip().splitlines()):
        try:
            data = json.loads(line)
        except ValueError:
            continue
        if isinstance(data, list):
            data = next((d for d in reversed(data) if isinstance(d, dict) and d.get("type") == "result"), None)
        if isinstance(data, dict):
            return data
    return None
