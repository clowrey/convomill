"""Claude as the assistant with an API key of the shop's own (claude_client.py: Claude through Claude Code's login).

Same instructions, same tools and the same execute_tool_call() as the other two; here the tools are the API's own, and an answer comes as a stream.
The key: ai_keys.py. What it costs: ai_costs.py.

Plain HTTPS with `requests`, which the Gemini client uses already, and not Anthropic's Python SDK: the service runs in the system's own Python (it
needs LinuxCNC's module), where a mill's Linux has no such package or an old one and does not take one from elsewhere. Everything that would be the
SDK's is between Answer and ask(): to change over, replace those two.

How a request is built, and why:
- cached for an hour: the tools and the instructions, and the tool table after them, each up to a mark. They are the same from one request to the
  next, and somebody at a mill comes back after more than five minutes. The program and the talk are cached for five, for the steps of one request.
- messages only ever grow within one request, thinking blocks go back as they came: the API refuses a conversation that was edited.
- effort is "medium" on purpose, as for the other Claude: a part is a page of numbers to get right, no research.
- a request that a model declines goes on to another one by itself ("fallbacks"); if that one declines too, it is said."""
from __future__ import annotations

import json
import os
import re
import threading
import time
from typing import Any, Callable
from urllib.parse import urlsplit

import requests

import ai_keys
import live_words
import voice_assistant as va

MODELS = {                                      # id -> what the page says; the first is taken when nothing was chosen
    "claude-opus-5-6": "The strong one (Opus 5.6)",
    "claude-sonnet-5-6": "The cheaper one (Sonnet 5.6), about half the price",
}
MODEL = next(iter(MODELS))
EFFORT = "medium"
MAX_TOKENS = 64000
STEPS = 5
VERSION = "2026-10-21"
FALLBACK = "server-side-fallback-2026-07-01"
CONNECT_S, SILENT_S, TOTAL_S = 10.0, 120.0, 900.0          # to connect; without a byte (the API sends a sign of life); for one answer
TRIES = 3
HOW = """
HOW TO ANSWER
You act only through the tools. Once you have seen that every call you made worked, end with one or two plain sentences for the operator,
without markdown: what was made, and what you assumed. A call that failed comes back with its message: correct it once.
"""


class ApiError(RuntimeError):
    """What went wrong, in words for the page. No key and no request is ever in them."""


# ------------------------------------------------------------------ the API
def base_url() -> str:
    """Where the key goes: the API, or what ANTHROPIC_BASE_URL says (a gateway of the shop's, a stand-in in the tests)."""
    url = (os.environ.get("ANTHROPIC_BASE_URL") or "").strip().rstrip("/") or "https://api.anthropic.com"
    u = urlsplit(url)
    if u.scheme != "https" and not (u.scheme == "http" and u.hostname in ("127.0.0.1", "localhost", "::1")):
        raise ApiError("ANTHROPIC_BASE_URL is no https address: the key is not sent there")
    return url


def why(status: int, kind: str, code: str, said: str) -> str:
    said = " ".join(ai_keys.hide(said).split())[:240]
    if status == 401 or kind == "authentication_error":
        return "The key is not accepted: it is wrong, or it was deleted. Put in another one"
    if status == 402 or kind == "billing_error":
        return "The key's account has no credit left. It is topped up on platform.claude.com, under Billing"
    if code == "enforced_spend_limit_reached":
        return "The key's account has come to its own spending limit for this month (platform.claude.com, under Limits)"
    if status == 429 or kind == "rate_limit_error":
        return "Too much at once for this key. Wait a minute, then try again"
    if status == 404 or kind == "not_found_error":
        return "The key's account can't use this model. Choose the other one"
    if status == 413 or kind == "request_too_large":
        return "That is too large to send. Take a smaller picture"
    if status == 529 or kind == "overloaded_error":
        return "Claude has too much to do just now. Try again in a minute"
    if status >= 500 or kind in ("api_error", "timeout_error"):
        return "Claude does not work just now. Try again in a few minutes"
    if status == 403 or kind == "permission_error":
        return f"The key may not do that. The answer was: {said}" if said else "The key may not do that"
    return f"Claude did not take the request: {said}" if said else f"Claude did not take the request ({status})"


class Answer:
    """One answer as its stream brings it: content blocks as they have to go back, the stop reason, and the usage so far."""

    def __init__(self, on_text: Callable[[str], None] | None = None, on_thought: Callable[[str], None] | None = None, on_call: Callable[[str, str], None] | None = None):
        self.model, self.stop, self.over, self.usage = "", "", False, {}
        self.explained = ""
        self._blocks: dict[int, dict] = {}
        self._parts: dict[int, list[str]] = {}
        self.bad: dict[str, str] = {}                      # id of a tool call -> its words, which are no JSON
        self._on_text = on_text or (lambda _t: None)
        self._on_thought, self._on_call = on_thought or (lambda _t: None), on_call or (lambda _n, _raw: None)

    def feed(self, ev: dict) -> None:
        kind = ev.get("type")
        if kind == "message_start":
            m = ev.get("message") or {}
            self.model = str(m.get("model") or "")
            self._count(m.get("usage"))
        elif kind == "content_block_start":
            self._blocks[ev["index"]], self._parts[ev["index"]] = dict(ev.get("content_block") or {}), []
        elif kind == "content_block_delta":
            b, d = self._blocks[ev["index"]], ev.get("delta") or {}
            if d.get("type") == "text_delta":
                b["text"] = b.get("text", "") + d["text"]
                self._on_text(d["text"])
            elif d.get("type") == "input_json_delta":
                self._parts[ev["index"]].append(d.get("partial_json") or "")
                self._on_call(str(b.get("name") or ""), "".join(self._parts[ev["index"]]))
            elif d.get("type") == "thinking_delta":
                b["thinking"] = b.get("thinking", "") + (d.get("thinking") or "")
                if d.get("thinking"):
                    self._on_thought(d["thinking"])
            elif d.get("type") == "signature_delta":
                b["signature"] = d.get("signature")
        elif kind == "content_block_stop":
            b, raw = self._blocks.get(ev["index"]) or {}, "".join(self._parts.get(ev["index"]) or [])
            if b.get("type") == "tool_use" and raw.strip():
                try:
                    b["input"] = json.loads(raw)
                except ValueError:
                    b["input"], self.bad[str(b.get("id"))] = {}, raw
        elif kind == "message_delta":
            d = ev.get("delta") or {}
            self.stop = str(d.get("stop_reason") or self.stop)
            self.explained = str((d.get("stop_details") or {}).get("explanation") or "")
            self._count(ev.get("usage"))
        elif kind == "message_stop":
            self.over = True
        elif kind == "error":
            e = ev.get("error") or {}
            raise ApiError(why(0, str(e.get("type") or "api_error"), "", str(e.get("message") or "")))

    def _count(self, usage: Any) -> None:
        if isinstance(usage, dict):             # each number is the sum so far
            self.usage.update({k: v for k, v in usage.items() if v is not None})

    @property
    def content(self) -> list[dict]:
        """As it has to go back. Of an answer that a second model finished, what the first one had thought and called is left out, as the API asks."""
        blocks = [self._blocks[i] for i in sorted(self._blocks)]
        cut = max((i for i, b in enumerate(blocks) if b.get("type") == "fallback"), default=-1)
        return [b for i, b in enumerate(blocks) if not (b.get("type") == "text" and not b.get("text")) and (i >= cut or b.get("type") in ("text", "fallback"))]


def ask(body: dict, key: str, answer: Answer, cancel: threading.Event, opened: Callable[[Any], None] = lambda _r: None, tries: int = TRIES) -> None:
    """Sends it and reads the stream into `answer`. What failed before an answer began is tried again when that can help."""
    url = base_url() + "/v1/messages"
    head = {"x-api-key": key, "anthropic-version": VERSION, "content-type": "application/json", "anthropic-beta": FALLBACK}
    t0 = time.monotonic()
    for left in range(tries - 1, -1, -1):
        if cancel.is_set():
            raise va._CancelledError()
        wait = 1.0 + 2.0 * (tries - 1 - left)
        resp = None
        try:
            # (no redirects: the key goes where it was meant to and nowhere else)
            resp = requests.post(url, headers=head, json={**body, "stream": True}, timeout=(CONNECT_S, SILENT_S), stream=True, allow_redirects=False)
            opened(resp)
            if resp.status_code == 200:
                return _read(resp, answer, cancel, t0)
            again, wait, words = _refused(resp, wait)
        except requests.exceptions.SSLError:
            again, words = False, "The connection to Claude is not safe, so nothing was sent. Is this computer's clock right?"
        except requests.exceptions.ReadTimeout:
            again, words = False, "Claude did not answer in time. Try again"
        except (requests.exceptions.RequestException, OSError):
            again, words = True, "No connection to Claude. Is this computer on the internet?"
        except (ValueError, KeyError, TypeError, AttributeError):          # a stream that is none
            again, words = False, "The answer was damaged on its way. Nothing of it was used. Try again"
        finally:
            opened(None)
            if resp is not None:
                resp.close()
        if cancel.is_set():
            raise va._CancelledError()
        if not again or not left or answer.model:
            raise ApiError(words if not answer.model else "The connection was lost before the answer was complete. Nothing of it was used")
        if cancel.wait(min(wait, 20.0)):
            raise va._CancelledError()


def _refused(resp: Any, wait: float) -> tuple[bool, float, str]:
    """(try again?, after how many seconds, in words)"""
    try:
        e = (resp.json() or {}).get("error") or {}
        kind, said, code = str(e.get("type") or ""), str(e.get("message") or ""), str((e.get("details") or {}).get("error_code") or "")
    except (ValueError, AttributeError):
        kind = said = code = ""
    try:
        wait = max(wait, float(resp.headers.get("retry-after") or 0))
    except ValueError:
        pass
    should = str(resp.headers.get("x-should-retry") or "").lower()
    again = should == "true" or should != "false" and (resp.status_code in (408, 409, 429) or resp.status_code >= 500)
    # (what asks for a long wait is said at once)
    return again and code != "enforced_spend_limit_reached" and wait <= 20.0, wait, why(resp.status_code, kind, code, said)


def _read(resp: Any, answer: Answer, cancel: threading.Event, t0: float) -> None:
    for line in resp.iter_lines():
        if cancel.is_set():
            raise va._CancelledError()
        if time.monotonic() - t0 > TOTAL_S:
            raise ApiError(f"No complete answer within {TOTAL_S / 60:.0f} minutes")
        if line.startswith(b"data:"):
            answer.feed(json.loads(line[5:]))
            if answer.over:
                return
    raise requests.exceptions.ConnectionError("it ended early")


def try_key(key: str, model: str, spent: Any = None) -> tuple[bool, str]:
    """One tiny request, to see whether the key works: (True, "") or (False, why)."""
    answer = Answer()
    try:
        ask({"model": model, "max_tokens": 64, "output_config": {"effort": "low"}, "messages": [{"role": "user", "content": "Say ok."}]}, key, answer, threading.Event(), tries=1)
        return True, ""
    except ApiError as exc:
        return False, str(exc)
    finally:
        _note(spent, answer)


def try_gemini(key: str, model: str) -> tuple[bool, str]:
    try:
        r = requests.post(f"{va.REST_BASE_URL}/{model}:generateContent", headers={"x-goog-api-key": key}, timeout=(CONNECT_S, 30), allow_redirects=False,
                          json={"contents": [{"role": "user", "parts": [{"text": "Say ok."}]}], "generationConfig": {"maxOutputTokens": 64}})
    except (requests.exceptions.RequestException, OSError):
        return False, "No connection to Gemini. Is this computer on the internet?"
    if r.ok:
        return True, ""
    try:
        said = str(((r.json() or {}).get("error") or {}).get("message") or "")
    except (ValueError, AttributeError):
        said = ""
    if r.status_code in (401, 403) or r.status_code == 400 and "api key" in said.lower():
        return False, "The key is not accepted: it is wrong, or it was deleted. Put in another one"
    if r.status_code == 429:
        return False, "The key is known, but its account has nothing left just now (no credit, or too much at once)"
    return False, f"Gemini did not take it: {' '.join(ai_keys.hide(said).split())[:200] or r.status_code}"


def _note(spent: Any, answer: Answer) -> dict | None:
    if spent is None or not answer.usage:
        return None
    try:
        return spent.note(answer.model, answer.usage)
    except OSError as exc:              # a full disk must not stop the part
        print(f"[convomill-web] what Claude cost could not be written down: {exc.strerror}", flush=True)
        return None


# ------------------------------------------------------------------ one request of the operator's
def three_parts(system: str) -> list[str]:
    """The instructions in the order in which they change: what never does, the tool table, the program and its part."""
    a = system.find("\nActive Tool Table: ")
    b = min((i for i in (system.find(w, a) for w in ("\nActive CAD Sidecar: ", "\nCurrent Program (")) if i > 0), default=-1) if a > 0 else -1
    return [system[:a], system[a:b], system[b:]] if 0 < a < b else [system]


def request_body(model: str, effort: str, system: str, tools: list[dict], prompt: str, images: list[dict]) -> dict:
    parts = three_parts(system)
    hour = {"cache_control": {"type": "ephemeral", "ttl": "1h"}}
    return {
        "model": model, "max_tokens": MAX_TOKENS, "output_config": {"effort": effort}, "fallbacks": "default",
        "thinking": {"type": "adaptive", "display": "summarized"},          # in words that can be read, for the page
        "cache_control": {"type": "ephemeral"},                    # on what comes last, moving on with it
        "tools": [{"name": t["name"], "description": t["description"], "input_schema": t["parameters"], "eager_input_streaming": True} for t in tools],
        "system": [{"type": "text", "text": p, **(hour if i < 2 and len(parts) > 1 else {})} for i, p in enumerate(parts)],
        "messages": [{"role": "user", "content": [
            *({"type": "image", "source": {"type": "base64", "media_type": i["mime"], "data": i["data"]}} for i in images), {"type": "text", "text": prompt}]}],
    }


def _lacks(tool: dict, args: Any) -> str:
    """The input comes as it was written, unchecked by the API: what is missing goes back at once. What is in it, execute_tool_call() judges."""
    if not isinstance(args, dict):
        return "The input is no object"
    missing = [k for k in tool["parameters"].get("required") or [] if k not in args]
    return f"Missing: {', '.join(missing)}" if missing else ""


def key_turn(client: Any, text: str, path_mode: str, auto_load_cad: bool | None, on_progress: Any, images: list[dict]) -> dict[str, Any]:
    """AssistantClient's turn with the shop's own key; the same result as the other two give, and "cost"."""
    import claude_client as cc

    def tell(kind: str, **kw: Any) -> None:
        if callable(on_progress):
            try:
                on_progress({"kind": kind, **kw})
            except Exception:  # noqa: BLE001  a page that went away must not stop the work
                pass

    def doing() -> Callable[[str, str], None]:
        last = [0.0]

        def on_call(name: str, raw: str) -> None:
            if time.monotonic() - last[0] > 0.15 or raw.endswith("}"):
                last[0] = time.monotonic()
                tell("doing", lines=live_words.short(live_words.call(name, live_words.so_far(raw), raw)), reply="")
        return on_call

    client._cancel_ev.clear()
    model = str(client.cfg.get("claude_key_model") or "")
    model = model if model in MODELS else MODEL
    out: dict[str, Any] = {"ok": False, "provider": "CLAUDE (OWN KEY)", "model": model, "transcript": text, "thoughts": [], "actions": [], "_streamed": callable(on_progress)}
    key, spent, go_on = ai_keys.claude_key(), client.spent, client.go_on
    client.go_on = False
    if not key:
        return {**out, "error": "There is no Claude key yet: put one in under Keys and cost, or choose another assistant"}
    over = spent.over()
    if over and not go_on:
        return {**out, "error": f"This month's limit of ${over['limit']:.2f} is reached (${over['spent']:.2f} spent). It is changed under Keys and cost"}
    auto_load = bool(client.cfg.get("auto_load_cad", True) if auto_load_cad is None else auto_load_cad)
    allowed = [n for n in va._allowed_tool_names(path_mode) if n not in va.DEV_TOOL_NAMES]
    tools = {d["name"]: cc._plain(d) for d in va.GEMINI_TOOL_DECLARATIONS if d["name"] in allowed}
    told = va.build_system_instruction(client.proxy.get_context(), path_mode=path_mode)
    past = cc.history_text(client._history)
    body = request_body(model, EFFORT, HOW + cc.RULES + told, list(tools.values()), (f"EARLIER\n{past}\n\n" if past else "") + f"OPERATOR: {text}", images)
    cost, reply, t0 = spent.none(), "", time.monotonic()
    thoughts: list[str] = []
    seen: set[str] = set()
    try:
        for step in range(STEPS):
            tell("sys", message="Claude is working on it" if not step else "Claude is looking at the result")
            if step:
                tell("doing", lines=[], reply="", note="Looking at what came out")
            answer = Answer(lambda t: tell("reply_delta", text=t), lambda t: (thoughts.append(t), tell("thought_delta", text=t)), doing())
            try:
                ask(body, key, answer, client._cancel_ev, client._set_active_resp)
            finally:
                got = _note(spent, answer)
                cost = spent.add(cost, got) if got else cost
            if answer.stop == "refusal":
                raise ApiError("Claude declined this one" + (f": {ai_keys.hide(answer.explained)[:200]}" if answer.explained else "") + ". Say it in other words, or choose another assistant")
            if answer.stop not in ("tool_use", "end_turn", "stop_sequence"):
                raise ApiError("The answer was too long and was cut off. Nothing of it was used. Ask for less at once" if answer.stop in ("max_tokens", "model_context_window_exceeded")
                               else "Claude stopped in the middle. Nothing of it was used. Try again")
            content = answer.content
            words = " ".join(b["text"].strip() for b in content if b.get("type") == "text").strip()
            reply = words or reply
            calls = [b for b in content if b.get("type") == "tool_use"] if answer.stop == "tool_use" else []
            if not calls:
                break
            results = []
            for c in calls:
                name, args = str(c.get("name") or ""), c.get("input")
                sig = name + json.dumps(args, sort_keys=True, default=str)
                wrong = ("The input is no JSON: send the whole call again" if str(c.get("id")) in answer.bad else f"There is no tool {name[:60]}" if name not in tools
                         else _lacks(tools[name], args) or ("That was done already: don't call it again" if sig in seen else ""))
                if client._cancel_ev.is_set():
                    raise va._CancelledError()
                if wrong:
                    results.append({"type": "tool_result", "tool_use_id": c["id"], "content": wrong, "is_error": True})
                    continue
                seen.add(sig)
                tell("tool", tool=name, args=args)
                res = va.execute_tool_call(name, dict(args), client.proxy, auto_load_cad=auto_load, on_progress=on_progress)
                act = {"tool": name, **res}
                out["actions"].append(act)
                tell("action", action=act)
                back = {k: (v[:8000] if isinstance(v, str) else v) for k, v in res.items() if k in ("ok", "message", "matches", "content", "files", "output", "warnings") and v is not None}
                results.append({"type": "tool_result", "tool_use_id": c["id"], "content": json.dumps(back, default=str), **({} if res.get("ok") else {"is_error": True})})
            # a new list each time, but nothing in it is ever changed
            body = {**body, "messages": [*body["messages"], {"role": "assistant", "content": content}, {"role": "user", "content": results}]}
    except va._CancelledError:
        out.update(cancelled=True, error="Stopped by operator")
    except ApiError as exc:
        out["error"] = str(exc)
    out["thoughts"] = ["".join(thoughts)] if thoughts else []
    done = out["actions"]
    if "error" not in out:
        out.update(ok=bool(reply or done) and (not done or bool(done[-1].get("ok"))), reply=re.sub(r"\*\*", "", reply))
        if reply:
            tell("reply", text=out["reply"])
    tell("turn_complete")
    out.update(cost=cost, seconds=round(time.monotonic() - t0, 1))
    try:
        spent.turn(client.chat, cc._made(out), cost)
    except OSError:
        pass
    return out
