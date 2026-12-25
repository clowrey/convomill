"""What Claude costs with a key of one's own: the prices, and what has been spent.

The tokens are the API's own numbers, answer by answer (claude_key.py hands each one's `usage` to note()). They are turned into dollars once,
by the table below, and added to the day and to the part that was being made. An answer that makes no part (a question back) goes to the part that
its chat makes next. An answer that was stopped counts with what the API had said by then, so the account's own bill can be a little higher.

ai_spent.json lies beside the login file and is the owner's alone; the month's limit is in it, too."""
from __future__ import annotations

import contextlib
import json
import math
import os
import threading
import time
from pathlib import Path
from typing import Any

import ai_keys

PRICES_OF = "2026-12-10"
# dollars a million tokens: (in, out, read from the cache). Into the cache: 1.25 times "in" for 5 minutes, twice for an hour.
# The ones that can't be chosen here are those the API may hand a declined request to.
PRICES = {
    "claude-opus-5-6": (4.0, 20.0, 0.20),
    "claude-sonnet-5-6": (2.0, 10.0, 0.10),
    "claude-opus-5-5": (4.0, 20.0, 0.20),
    "claude-opus-5": (5.0, 25.0, 0.50),
    "claude-opus-4-8": (5.0, 25.0, 0.50),
    "claude-sonnet-5-5": (2.0, 10.0, 0.10),
    "claude-sonnet-5": (2.0, 10.0, 0.20),
}
KEEP_DAYS, KEEP_PARTS, KEEP_CHATS = 400, 300, 40
MOST = 100_000.0


def _n(v: Any) -> int:
    return int(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and v > 0 else 0


def tokens(usage: dict) -> dict:
    """{"in": at the full price, "read", "hour": into the cache for an hour, "write": for 5 minutes, "out"}"""
    wrote = _n(usage.get("cache_creation_input_tokens"))
    hour = min(wrote, _n((usage.get("cache_creation") or {}).get("ephemeral_1h_input_tokens")))
    return {"in": _n(usage.get("input_tokens")), "read": _n(usage.get("cache_read_input_tokens")), "hour": hour, "write": wrote - hour, "out": _n(usage.get("output_tokens"))}


def dollars(model: str, usage: dict) -> float:
    t = tokens(usage)
    # a model that is not in the table counts as the dearest one in it: too much is better than too little
    p_in, p_out, p_read = PRICES.get(model) or max(PRICES.values())
    return (t["in"] * p_in + t["read"] * p_read + t["write"] * 1.25 * p_in + t["hour"] * 2 * p_in + t["out"] * p_out) / 1e6


def attempts(model: str, usage: dict) -> list[tuple[str, dict]]:
    """What one answer is billed as: itself, or each model that worked on it when the first one declined (`usage.iterations`)."""
    its = [i for i in usage.get("iterations") or [] if isinstance(i, dict) and "input_tokens" in i]
    return [(str(i.get("model") or model), i) for i in its] if len(its) > 1 else [(model, usage)]


def none() -> dict:
    return {"usd": 0.0, "in": 0, "out": 0, "n": 0}


def add(a: dict, b: dict) -> dict:
    return {k: round(a.get(k, 0) + b.get(k, 0), 6) if k == "usd" else a.get(k, 0) + b.get(k, 0) for k in ("usd", "in", "out", "n")}


class Spent:
    """The file, read anew when it has changed, written under a lock: examples run side by side in processes of their own."""

    none, add = staticmethod(none), staticmethod(add)

    def __init__(self, path: Path | None = None, *, clock=time.time):
        self._path, self._clock, self._lock = path, clock, threading.Lock()
        self._read: tuple[Any, dict] = (None, {})

    @property
    def path(self) -> Path:
        return self._path or ai_keys.settings_dir() / "ai_spent.json"

    def _day(self) -> str:
        return time.strftime("%Y-%m-%d", time.localtime(self._clock()))

    def _load(self) -> dict:
        try:
            st = self.path.stat()
        except OSError:
            return {}
        mark = (str(self.path), st.st_mtime_ns, st.st_size, st.st_ino)
        if self._read[0] != mark:
            try:
                d = json.loads(self.path.read_text(encoding="utf-8"))
                if not isinstance(d, dict) or any(not isinstance(d.get(k, {}), dict) for k in ("days", "parts", "open")):
                    raise ValueError("not what this writes")
            except (OSError, ValueError):
                with contextlib.suppress(OSError):          # kept aside, not written over
                    os.replace(self.path, self.path.with_suffix(".bad.json"))
                return {}
            self._read = (mark, d)
        return self._read[1]

    @contextlib.contextmanager
    def _change(self):
        with self._lock:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            fd = -1
            try:
                with contextlib.suppress(ImportError, OSError):       # (a folder on the network may have no locks)
                    import fcntl
                    fd = os.open(self.path.parent, os.O_RDONLY)
                    fcntl.flock(fd, fcntl.LOCK_EX)
                self._read = (None, {})
                d = json.loads(json.dumps(self._load()))
                yield d
                ai_keys.write_private(self.path, json.dumps(d, indent=1) + "\n")
            finally:
                if fd >= 0:
                    os.close(fd)

    def note(self, model: str, usage: dict) -> dict:
        """One answer of the API, onto its day. Gives what it came to, for the turn."""
        got = none()
        for m, u in attempts(model, usage):
            t = tokens(u)
            got = add(got, {"usd": dollars(m, u), "in": sum(t.values()) - t["out"], "out": t["out"], "n": 0})
        got["n"] = 1
        if got["in"] or got["out"]:
            with self._change() as d:
                days = d.setdefault("days", {})
                days[self._day()] = add(days.get(self._day(), {}), got)
                for old in sorted(days)[:-KEEP_DAYS]:
                    del days[old]
        return got

    def turn(self, chat: str, part: str, got: dict) -> None:
        """All answers to one request: onto the part that it made, or kept for the one this chat makes next."""
        if not got["n"]:
            return
        with self._change() as d:
            waiting, parts = d.setdefault("open", {}), d.setdefault("parts", {})
            if part:
                parts[part] = add(add(parts.pop(part, {}), waiting.pop(chat, {})), got)          # (the last one made comes last)
                for old in list(parts)[:-KEEP_PARTS]:
                    del parts[old]
            else:
                waiting[chat] = add(waiting.pop(chat, {}), got)
                for old in list(waiting)[:-KEEP_CHATS]:
                    del waiting[old]

    def set_limit(self, usd: Any) -> str:
        """None or 0: no limit. Gives "" or why not."""
        if usd is None or usd == "" or usd == 0:
            usd = 0.0
        if isinstance(usd, bool) or not isinstance(usd, (int, float)) or not math.isfinite(usd) or not 0 <= usd <= MOST:
            return "The limit is a number of dollars, such as 20"
        with self._change() as d:
            d["limit"] = round(float(usd), 2)
        return ""

    def says(self, part: str = "", chat: str = "") -> dict:
        d, today = self._load(), self._day()
        days = d.get("days") or {}
        month = none()
        for day, v in days.items():
            if day.startswith(today[:7]):
                month = add(month, v)
        of_part = add((d.get("parts") or {}).get(part) or {}, (d.get("open") or {}).get(chat) or {})
        return {"part": of_part, "today": add(days.get(today) or {}, {}), "month": month, "limit": float(d.get("limit") or 0), "prices_of": PRICES_OF}

    def over(self) -> dict | None:
        """{"spent", "limit"} once this month has come to the limit."""
        s = self.says()
        return {"spent": s["month"]["usd"], "limit": s["limit"]} if s["limit"] and s["month"]["usd"] >= s["limit"] else None
