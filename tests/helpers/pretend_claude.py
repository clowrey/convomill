#!/usr/bin/env python3
"""pretend_claude.py - a stand-in for the Claude API, on this computer: for the tests, and for trying the page and run_examples.py without a key.

  python3 pretend_claude.py [--port 8099] [--slow S]
  then start the console with  ANTHROPIC_BASE_URL=http://127.0.0.1:8099  and put in any key that begins with sk-ant-pretend

It is as strict as the API where a mistake of ours would show: headers, fields a model refuses, tool results that don't belong to a call, a
conversation that was edited after a thinking block. It answers as a stream, in small pieces, and counts tokens and what is in the cache in the
API's own fields (a token is three characters here: a made-up number). By itself it knows the examples of the page and answers each with its own
part, or asks where the example wants that; other requests get a plate. No answer of it says anything about how good Claude is."""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
EXAMPLES = folders.REPO / "examples/ask-the-assistant/examples.json"
KNOWN = ("claude-opus-5-6", "claude-sonnet-5-6")
FIELDS = {"model", "max_tokens", "messages", "system", "tools", "tool_choice", "output_config", "thinking", "cache_control", "fallbacks", "stream"}


class Refuse(Exception):
    """An answer that is an error: Refuse(status, type, message, code)"""


def _size(v: Any) -> int:
    if isinstance(v, dict) and v.get("type") == "image":
        return 1600
    if isinstance(v, dict):
        return sum(_size(x) + 1 for x in v.values())
    if isinstance(v, list):
        return sum(_size(x) for x in v)
    return len(str(v)) // 3


def example_answer(body: dict) -> list[dict]:
    """The part of the example that is asked for, as the assistant would give it; words once it is made."""
    last = body["messages"][-1]["content"]
    if isinstance(last, list) and last[0].get("type") == "tool_result":
        return [{"type": "text", "text": "It is made, with through holes where no depth was given."}]
    text = last if isinstance(last, str) else " ".join(b.get("text", "") for b in last)
    for e in json.loads(EXAMPLES.read_text(encoding="utf-8"))["examples"]:
        said = e["say"] if isinstance(e["say"], str) else e["say"][-1]
        if said and said.strip()[:200] in text:
            if e["expect"] == "ask":
                return [{"type": "text", "text": "One thing is missing: which size is it?"}]
            return [call("generate_cad_and_cam_part", {"part_spec": spec_of(e["part"])})]
    return [call("generate_cad_and_cam_part", {"part_spec": spec_of({"units": "inch", "stock": [4, 3, 0.5], "features": [{"type": "hole", "at": [[2, 1.5]], "dia": 0.5}]})})]


def spec_of(part: dict, name: str = "PRETEND") -> dict:
    feats = [f for f in copy.deepcopy(part["features"]) if f["type"] not in ("chamfer", "note")]
    for f in feats:
        if f["type"] in ("hole", "pocket", "slot", "outside"):
            f["depth"] = f.get("depth") or "through"
    return {"name": name, "units": part["units"], "origin": "corner", "stock": dict(zip("xyz", part["stock"])), "features": feats}


def call(name: str, args: dict) -> dict:
    return {"type": "tool_use", "name": name, "input": args}


class PretendClaude:
    """answer(body) -> content blocks, or raises Refuse. A dict {"blocks", "stop", "usage", "model", "cut": drop the line after so many pieces, "details"} says more."""

    def __init__(self, answer: Callable[[dict], Any] = example_answer, port: int = 0, key: str = "sk-ant-pretend", slow: float = 0.0):
        self.answer, self.key, self.slow = answer, key, slow
        self.asked: list[dict] = []
        self.heads: list[dict] = []
        self._cache: dict[str, int] = {}
        self._signed: dict[str, str] = {}
        self._lock = threading.Lock()
        self._n = 0
        me = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *_a):
                pass

            def do_POST(self):  # noqa: N802
                raw = self.rfile.read(int(self.headers.get("content-length") or 0))
                try:
                    me._serve(self, raw)
                except Refuse as r:
                    status, kind, said, *more = r.args
                    e = {"type": kind, "message": said, **({"details": {"error_code": more[0]}} if more and more[0] else {})}
                    body = json.dumps({"type": "error", "error": e, "request_id": "req_pretend"}).encode()
                    self.send_response(status)
                    self.send_header("content-type", "application/json")
                    self.send_header("content-length", str(len(body)))
                    for k, v in (more[1] if len(more) > 1 else {}).items():
                        self.send_header(k, v)
                    self.end_headers()
                    self.wfile.write(body)
                except (BrokenPipeError, ConnectionResetError):
                    self.close_connection = True

        self.srv = ThreadingHTTPServer(("127.0.0.1", port), Handler)
        self.srv.daemon_threads = True
        self.srv.handle_error = lambda *_a: None              # (a request that was stopped)
        self.url = f"http://127.0.0.1:{self.srv.server_port}"

    def start(self) -> "PretendClaude":
        threading.Thread(target=self.srv.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()
        return self

    def stop(self) -> None:
        self.srv.shutdown()
        self.srv.server_close()

    # ---- what the API checks
    def _serve(self, h: Any, raw: bytes) -> None:
        head = {k.lower(): v for k, v in h.headers.items()}
        self.heads.append(head)
        if h.path != "/v1/messages":
            raise Refuse(404, "not_found_error", "Not found")
        if not head.get("x-api-key", "").startswith(self.key):
            raise Refuse(401, "authentication_error", "invalid x-api-key")
        if head.get("anthropic-version") != "2026-10-21" or not head.get("content-type", "").startswith("application/json"):
            raise Refuse(400, "invalid_request_error", "anthropic-version: header is required")
        body = json.loads(raw)
        self._check(body, head)
        self.asked.append(copy.deepcopy(body))
        got = self.answer(body)
        got = got if isinstance(got, dict) else {"blocks": got}
        self._stream(h, body, got)

    def _check(self, b: dict, head: dict) -> None:
        def no(said: str) -> None:
            raise Refuse(400, "invalid_request_error", said)
        if set(b) - FIELDS:
            no(f"{sorted(set(b) - FIELDS)[0]}: Extra inputs are not permitted")
        if b.get("model") not in KNOWN:
            raise Refuse(404, "not_found_error", f"model: {b.get('model')}")
        if not isinstance(b.get("max_tokens"), int) or not 0 < b["max_tokens"] <= 128000:
            no("max_tokens: Field required")
        if "fallbacks" in b and "server-side-fallback-2026-07-01" not in head.get("anthropic-beta", ""):
            no("fallbacks: Extra inputs are not permitted")
        if (b.get("thinking") or {"type": "adaptive"})["type"] != "adaptive" or (b.get("tool_choice") or {"type": "auto"})["type"] not in ("auto", "none"):
            no("not supported for this model")
        if (b.get("output_config") or {}).get("effort", "medium") not in ("low", "medium", "high", "xhigh", "max"):
            no("output_config.effort: not one of them")
        for t in b.get("tools") or []:
            if (t.get("input_schema") or {}).get("type") != "object" or not t.get("description") or set(t) - {"name", "description", "input_schema", "eager_input_streaming", "strict", "cache_control"}:
                no(f"tools: {t.get('name')}")
            if any(isinstance(v, str) and v != v.lower() for v in _types(t["input_schema"])):
                no("tools: JSON schema is invalid")
        marks = [s["cache_control"].get("ttl", "5m") for s in b.get("system") or [] if isinstance(s, dict) and s.get("cache_control")] + (["5m"] if b.get("cache_control") else [])
        if len(marks) > 4 or marks != sorted(marks):         # "1h" sorts before "5m"
            no("cache_control: a longer ttl must not come after a shorter one")
        msgs = b.get("messages") or no("messages: at least one message is required")
        if msgs[0]["role"] != "user" or msgs[-1]["role"] != "user":
            no("messages: must begin and end with a user message")
        open_calls: list[str] = []
        for i, m in enumerate(msgs):
            blocks = m["content"] if isinstance(m["content"], list) else [{"type": "text", "text": m["content"]}]
            results = [c["tool_use_id"] for c in blocks if c.get("type") == "tool_result"]
            if sorted(results) != sorted(open_calls):
                no(f"messages.{i}: `tool_use` ids were found without `tool_result` blocks immediately after")
            open_calls = [c["id"] for c in blocks if c.get("type") == "tool_use"]
            for j, c in enumerate(blocks):
                if c.get("type") == "text" and not c.get("text"):
                    no(f"messages.{i}: text content blocks must be non-empty")
                if c.get("type") == "thinking" and self._signed.get(c.get("signature") or "") != self._mark({**b, "messages": msgs[:i]}):
                    no(f"messages.{i}.content.{j}: the conversation before this thinking block was changed")

    @staticmethod
    def _mark(b: dict) -> str:
        return hashlib.sha256(json.dumps([b.get("tools"), b.get("system"), b["messages"]]).encode()).hexdigest()

    def _usage(self, b: dict) -> dict:
        """What is read from the cache and what is written into it, by the marks of the request."""
        pre, at, places = json.dumps(b.get("tools")), _size(b.get("tools")), []
        for s in b.get("system") or [] if isinstance(b.get("system"), list) else []:
            pre, at = pre + json.dumps(s["text"]), at + _size(s["text"])
            if s.get("cache_control"):
                places.append((pre, at, s["cache_control"].get("ttl", "5m")))
        for m in b["messages"]:
            pre, at = pre + json.dumps(m), at + _size(m["content"])
            if b.get("cache_control"):
                places.append((pre, at, "5m"))
        read, hour, five = 0, 0, 0
        with self._lock:
            for text, size, ttl in places:
                k = hashlib.sha256(text.encode()).hexdigest()
                if k in self._cache:
                    read, hour, five = size, 0, 0
                    continue
                self._cache[k] = size
                new = size - read - hour - five
                hour, five = (hour + new, five) if ttl == "1h" else (hour, five + new)
        return {"input_tokens": at - read - hour - five, "cache_read_input_tokens": read, "cache_creation_input_tokens": hour + five,
                "cache_creation": {"ephemeral_1h_input_tokens": hour, "ephemeral_5m_input_tokens": five}}

    # ---- the answer
    def _stream(self, h: Any, body: dict, got: dict) -> None:
        with self._lock:
            self._n += 1
            n = self._n
        blocks = copy.deepcopy(got["blocks"])
        for i, b in enumerate(blocks):
            if b["type"] == "tool_use":
                b.setdefault("id", f"toolu_{n}_{i}")
        if body.get("tools") and blocks and not any(b["type"] == "thinking" for b in blocks):
            blocks.insert(0, {"type": "thinking", "thinking": "", "signature": f"sig{n}"})
        for b in blocks:
            if b["type"] == "thinking":
                self._signed[b["signature"]] = self._mark(body)
        stop = got.get("stop") or ("tool_use" if any(b["type"] == "tool_use" for b in blocks) else "end_turn")
        usage = {**self._usage(body), **got.get("usage", {})}
        out = got.get("out") or 300 + _size([b.get("input") or b.get("text") or "" for b in blocks])
        h.send_response(200)
        h.send_header("content-type", "text/event-stream")
        h.send_header("transfer-encoding", "chunked")
        h.end_headers()
        sent = 0

        def send(ev: dict) -> None:
            nonlocal sent
            sent += 1
            if got.get("cut") and sent > got["cut"]:
                h.close_connection = True
                h.connection.close()
                raise BrokenPipeError
            data = f"event: {ev['type']}\ndata: {json.dumps(ev)}\n\n".encode()
            h.wfile.write(f"{len(data):x}\r\n".encode() + data + b"\r\n")
            h.wfile.flush()
            if self.slow:
                time.sleep(self.slow)
        send({"type": "message_start", "message": {"id": f"msg_{n}", "type": "message", "role": "assistant", "model": got.get("model") or body["model"], "content": [],
                                                   "stop_reason": None, "usage": {**usage, "output_tokens": 1}}})
        send({"type": "ping"})
        for i, b in enumerate(blocks):
            text, js = b.get("text", ""), b.get("raw") or json.dumps(b.get("input", {}))
            empty = {**{k: v for k, v in b.items() if k not in ("raw", "signature")}, **({"text": ""} if b["type"] == "text" else {"input": {}} if b["type"] == "tool_use" else {})}
            send({"type": "content_block_start", "index": i, "content_block": empty})
            if b["type"] == "thinking":
                send({"type": "content_block_delta", "index": i, "delta": {"type": "thinking_delta", "thinking": ""}})
                send({"type": "content_block_delta", "index": i, "delta": {"type": "signature_delta", "signature": b["signature"]}})
            for k in range(0, len(text), 9):
                send({"type": "content_block_delta", "index": i, "delta": {"type": "text_delta", "text": text[k:k + 9]}})
            if b["type"] == "tool_use":
                for k in range(0, len(js), 40):
                    send({"type": "content_block_delta", "index": i, "delta": {"type": "input_json_delta", "partial_json": js[k:k + 40]}})
            send({"type": "content_block_stop", "index": i})
        if got.get("error"):
            send({"type": "error", "error": {"type": got["error"], "message": got["error"]}})
            h.close_connection = True
            return
        send({"type": "message_delta", "delta": {"stop_reason": stop, "stop_details": got.get("details")}, "usage": {"output_tokens": out, **({"iterations": got["iterations"]} if got.get("iterations") else {})}})
        send({"type": "message_stop"})
        h.wfile.write(b"0\r\n\r\n")


def _types(schema: Any):
    if isinstance(schema, dict):
        for k, v in schema.items():
            if k == "type" and isinstance(v, str):
                yield v
            yield from _types(v)
    elif isinstance(schema, list):
        for v in schema:
            yield from _types(v)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=8099)
    ap.add_argument("--slow", type=float, default=0.02, help="seconds between two pieces of an answer")
    a = ap.parse_args()
    p = PretendClaude(port=a.port, slow=a.slow)
    print(f"A stand-in for the Claude API: ANTHROPIC_BASE_URL={p.url}, and any key that begins with {p.key}", flush=True)
    try:
        p.srv.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
