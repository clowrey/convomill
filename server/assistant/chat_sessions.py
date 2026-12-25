"""Persistent lossless chat session history (Claude Code + Antigravity style).

Stores every voice / text / Live Talk conversation cleanly per session under
``<voice_config_dir>/sessions/`` (respecting ``CONVOMILL_VOICE_CONFIG_DIR``):
  - ``index.json`` — metadata & active session pointer (newest-first, never purged)
  - ``<session_id>/transcript_full.jsonl`` — 100% lossless archive of every turn
  - ``<session_id>/transcript.jsonl`` — compact transcript with ``truncated_fields``
"""
from __future__ import annotations

from datetime import datetime
import json
import os
from pathlib import Path
import re
import threading
import time
from typing import Any, Callable
import uuid

import ai_keys
import settings

_COMPACT_STR_LIMIT = 600
_COMPACT_LIST_LIMIT = 24


def _real_user_home() -> Path:
    try:
        import pwd

        return Path(pwd.getpwuid(os.getuid()).pw_dir)
    except Exception:
        pass
    return Path.home()


def resolve_voice_config_dir() -> Path:
    return settings.voice()


def get_sessions_dir() -> Path:
    """Return persistent sessions root directory (respecting CONVOMILL_VOICE_CONFIG_DIR)."""
    return resolve_voice_config_dir() / "sessions"


def _redact_secrets(text: str) -> str:
    return ai_keys.hide(str(text or ""))


def _redact_obj(obj: Any) -> Any:
    if isinstance(obj, str):
        return _redact_secrets(obj)
    if isinstance(obj, dict):
        return {str(k): _redact_obj(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_redact_obj(v) for v in obj]
    return obj


def _compact_obj(obj: Any, path: str, truncated: set[str]) -> Any:
    if isinstance(obj, str):
        clean = _redact_secrets(obj)
        if len(clean) > _COMPACT_STR_LIMIT:
            if path:
                truncated.add(path)
            return clean[:_COMPACT_STR_LIMIT] + f"... [+{len(clean) - _COMPACT_STR_LIMIT} chars]"
        return clean
    if isinstance(obj, dict):
        out: dict[str, Any] = {}
        for k, v in obj.items():
            ks = str(k)
            sub_path = f"{path}.{ks}" if path else ks
            out[ks] = _compact_obj(v, sub_path, truncated)
        return out
    if isinstance(obj, (list, tuple)):
        items = list(obj)
        if len(items) > _COMPACT_LIST_LIMIT:
            if path:
                truncated.add(path)
            kept = [_compact_obj(v, f"{path}[]", truncated) for v in items[:_COMPACT_LIST_LIMIT]]
            kept.append(f"... [{len(items) - _COMPACT_LIST_LIMIT} more items]")
            return kept
        return [_compact_obj(v, f"{path}[]", truncated) for v in items]
    return obj


def _chmod_safe(path: Path, mode: int) -> None:
    try:
        os.chmod(path, mode)
    except OSError:
        pass


def _make_title_from_text(text: str, *, program_name: str = "") -> str:
    clean = " ".join(str(text or "").split()).strip()
    if clean and clean != "(voice audio)":
        if len(clean) <= 54:
            return clean
        return clean[:51].rstrip() + "..."
    if program_name:
        return f"Program {program_name}"
    return "Voice Session"


class ChatSessionStore:
    """Thread-safe persistent per-session JSONL store with compaction & search."""

    def __init__(self, sessions_dir: Path | None = None):
        self._explicit_dir = Path(sessions_dir) if sessions_dir is not None else None
        self._lock = threading.RLock()

    @property
    def root_dir(self) -> Path:
        return self._explicit_dir if self._explicit_dir is not None else get_sessions_dir()

    @property
    def index_path(self) -> Path:
        return self.root_dir / "index.json"

    def _session_dir(self, session_id: str) -> Path:
        safe_id = re.sub(r"[^A-Za-z0-9_.-]+", "_", str(session_id or "").strip())
        return self.root_dir / safe_id

    def _ensure_root(self) -> Path:
        root = self.root_dir
        root.mkdir(parents=True, exist_ok=True)
        _chmod_safe(root, 0o700)
        return root

    def _load_index_locked(self) -> dict[str, Any]:
        p = self.index_path
        if p.is_file():
            try:
                data = json.loads(p.read_text(encoding="utf-8"))
                if isinstance(data, dict) and isinstance(data.get("sessions"), list):
                    data.setdefault("active_session_id", "")
                    return data
            except (OSError, json.JSONDecodeError):
                pass
        return {"active_session_id": "", "sessions": []}

    def _save_index_locked(self, data: dict[str, Any]) -> None:
        self._ensure_root()
        sessions = list(data.get("sessions") or [])
        sessions.sort(key=lambda s: (float(s.get("updated_at_ts") or 0.0), str(s.get("id") or "")), reverse=True)
        data["sessions"] = sessions
        tmp = self.index_path.with_suffix(f".tmp.{os.getpid()}.{threading.get_ident()}")
        tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
        _chmod_safe(tmp, 0o600)
        os.replace(tmp, self.index_path)

    def _append_jsonl_locked(self, path: Path, record: dict[str, Any]) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        _chmod_safe(path.parent, 0o700)
        line = json.dumps(record, ensure_ascii=False) + "\n"
        with path.open("a", encoding="utf-8") as fh:
            fh.write(line)
        _chmod_safe(path, 0o600)

    def _write_dual_record_locked(self, session_id: str, full_rec: dict[str, Any]) -> None:
        sdir = self._session_dir(session_id)
        safe_full = _redact_obj(full_rec)
        self._append_jsonl_locked(sdir / "transcript_full.jsonl", safe_full)

        truncated: set[str] = set()
        compact_rec = _compact_obj(safe_full, "", truncated)
        if truncated and isinstance(compact_rec, dict):
            compact_rec["truncated_fields"] = sorted(truncated)
        self._append_jsonl_locked(sdir / "transcript.jsonl", compact_rec)

    def create_session(self, title: str = "") -> dict[str, Any]:
        """Create and activate a new chat session without disturbing existing archives."""
        with self._lock:
            now = time.time()
            iso = datetime.fromtimestamp(now).isoformat(timespec="seconds")
            sid = f"{time.strftime('%Y%m%d-%H%M%S', time.localtime(now))}-{uuid.uuid4().hex[:4]}"
            clean_title = str(title or "").strip() or "New Chat"
            meta = {
                "id": sid,
                "title": clean_title,
                "created_at": iso,
                "updated_at": iso,
                "updated_at_ts": now,
                "turn_count": 0,
                "program_name": "",
                "preview": "",
                "compacted_turns": 0,
            }
            self._write_dual_record_locked(
                sid,
                {
                    "type": "session_start",
                    "session_id": sid,
                    "title": clean_title,
                    "ts": iso,
                    "ts_hms": datetime.fromtimestamp(now).strftime("%H:%M:%S"),
                },
            )
            idx = self._load_index_locked()
            idx["sessions"] = [s for s in idx["sessions"] if s.get("id") != sid]
            idx["sessions"].insert(0, meta)
            idx["active_session_id"] = sid
            self._save_index_locked(idx)
            return dict(meta)

    def get_session_meta(self, session_id: str) -> dict[str, Any] | None:
        with self._lock:
            idx = self._load_index_locked()
            for s in idx["sessions"]:
                if s.get("id") == session_id:
                    return dict(s)
            return None

    def get_or_create_active_session(self) -> dict[str, Any]:
        """Resume the most recent active session from disk, or create one if none exist."""
        with self._lock:
            idx = self._load_index_locked()
            act_id = str(idx.get("active_session_id") or "")
            if act_id:
                for s in idx["sessions"]:
                    if s.get("id") == act_id and self._session_dir(act_id).is_dir():
                        return dict(s)
            for s in idx["sessions"]:
                sid = str(s.get("id") or "")
                if sid and self._session_dir(sid).is_dir():
                    idx["active_session_id"] = sid
                    self._save_index_locked(idx)
                    return dict(s)
            return self.create_session()

    def set_active_session(self, session_id: str) -> dict[str, Any] | None:
        with self._lock:
            idx = self._load_index_locked()
            for s in idx["sessions"]:
                if s.get("id") == session_id and self._session_dir(session_id).is_dir():
                    idx["active_session_id"] = session_id
                    self._save_index_locked(idx)
                    return dict(s)
            return None

    def rename_session(self, session_id: str, title: str) -> dict[str, Any] | None:
        clean = str(title or "").strip()
        if not clean:
            return None
        with self._lock:
            idx = self._load_index_locked()
            found = None
            for s in idx["sessions"]:
                if s.get("id") == session_id:
                    s["title"] = clean[:80]
                    found = dict(s)
                    break
            if found is not None:
                now = time.time()
                self._write_dual_record_locked(
                    session_id,
                    {
                        "type": "meta",
                        "title": found["title"],
                        "ts": datetime.fromtimestamp(now).isoformat(timespec="seconds"),
                        "ts_hms": datetime.fromtimestamp(now).strftime("%H:%M:%S"),
                    },
                )
                self._save_index_locked(idx)
            return found

    def read_session_records(self, session_id: str, *, full: bool = False) -> list[dict[str, Any]]:
        fname = "transcript_full.jsonl" if full else "transcript.jsonl"
        p = self._session_dir(session_id) / fname
        if not p.is_file() and not full:
            p = self._session_dir(session_id) / "transcript_full.jsonl"
        if not p.is_file():
            return []
        out: list[dict[str, Any]] = []
        try:
            for line in p.read_text(encoding="utf-8", errors="replace").splitlines():
                raw = line.strip()
                if not raw:
                    continue
                try:
                    rec = json.loads(raw)
                    if isinstance(rec, dict):
                        out.append(rec)
                except json.JSONDecodeError:
                    continue
        except OSError:
            return []
        return out

    def append_turn(
        self,
        session_id: str,
        *,
        user_text: str,
        reply: str = "",
        thoughts: list[str] | None = None,
        actions: list[dict[str, Any]] | None = None,
        audio_file: str | None = None,
        program_name: str = "",
        mode: str = "AUTO",
        provider: str = "",
        model: str = "",
        cancelled: bool = False,
        error: str = "",
        kind: str = "turn",
    ) -> dict[str, Any]:
        """Append one complete lossless turn (+ compact counterpart) and update index."""
        with self._lock:
            now = time.time()
            dt = datetime.fromtimestamp(now)
            iso = dt.isoformat(timespec="seconds")
            hms = dt.strftime("%H:%M:%S")
            idx = self._load_index_locked()
            meta = None
            for s in idx["sessions"]:
                if s.get("id") == session_id:
                    meta = s
                    break
            if meta is None:
                meta = self.create_session()
                session_id = meta["id"]
                idx = self._load_index_locked()
                meta = next(s for s in idx["sessions"] if s.get("id") == session_id)

            turn_index = int(meta.get("turn_count") or 0) + 1
            rec: dict[str, Any] = {
                "type": kind or "turn",
                "turn_index": turn_index,
                "ts": iso,
                "ts_hms": hms,
                "user_text": str(user_text or "").strip(),
                "reply": str(reply or "").strip(),
                "thoughts": [str(t) for t in (thoughts or []) if str(t).strip()],
                "actions": [dict(a) for a in (actions or []) if isinstance(a, dict)],
                "audio_file": str(audio_file or "").strip() or None,
                "program_name": str(program_name or "").strip(),
                "mode": str(mode or "AUTO").strip(),
                "provider": str(provider or "").strip(),
                "model": str(model or "").strip(),
                "cancelled": bool(cancelled),
                "error": str(error or "").strip(),
            }
            self._write_dual_record_locked(session_id, rec)

            if str(meta.get("title") or "") in ("", "New Chat", "Voice Session"):
                meta["title"] = _make_title_from_text(rec["user_text"], program_name=rec["program_name"])
            meta["turn_count"] = turn_index
            meta["updated_at"] = iso
            meta["updated_at_ts"] = now
            if rec["program_name"]:
                meta["program_name"] = rec["program_name"]
            prev = rec["reply"] or rec["error"] or rec["user_text"]
            meta["preview"] = " ".join(prev.split())[:120]
            self._save_index_locked(idx)
            return dict(meta)

    def list_sessions(self, query: str = "", limit: int = 50) -> list[dict[str, Any]]:
        with self._lock:
            idx = self._load_index_locked()
            sessions = [dict(s) for s in idx["sessions"] if self._session_dir(str(s.get("id") or "")).is_dir()]
        q_tokens = [t.lower() for t in str(query or "").split() if t.strip()]
        cap = max(1, int(limit or 50))
        if not q_tokens:
            return sessions[:cap]
        matched: list[dict[str, Any]] = []
        for s in sessions:
            meta_hay = " ".join(
                str(s.get(k) or "") for k in ("id", "title", "program_name", "preview", "updated_at")
            ).lower()
            if all(tok in meta_hay for tok in q_tokens):
                matched.append(s)
                continue
            sid = str(s.get("id") or "")
            p = self._session_dir(sid) / "transcript.jsonl"
            try:
                body = p.read_text(encoding="utf-8", errors="replace").lower() if p.is_file() else ""
            except OSError:
                body = ""
            combined = meta_hay + "\n" + body
            if all(tok in combined for tok in q_tokens):
                matched.append(s)
            if len(matched) >= cap:
                break
        return matched[:cap]

    @staticmethod
    def _turn_to_model_pair(rec: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]] | None:
        utxt = str(rec.get("user_text") or "").strip()
        if not utxt:
            return None
        acts = rec.get("actions") or []
        act_bits = [
            f"{a.get('tool')}: {a.get('message', '')}".strip(": ")
            for a in acts
            if isinstance(a, dict) and (a.get("tool") or a.get("message"))
        ]
        reply = str(rec.get("reply") or "").strip()
        err = str(rec.get("error") or "").strip()
        if act_bits and reply:
            mtxt = f"[{'; '.join(act_bits)}] {reply}"
        elif act_bits:
            mtxt = "; ".join(act_bits)
        elif reply:
            mtxt = reply
        elif err:
            mtxt = f"[Error: {err}]"
        else:
            mtxt = "Done"
        return (
            {"role": "user", "parts": [{"text": utxt[:3000]}]},
            {"role": "model", "parts": [{"text": mtxt[:3000]}]},
        )

    @staticmethod
    def _deterministic_summary(turns: list[dict[str, Any]]) -> str:
        lines: list[str] = []
        progs: list[str] = []
        for t in turns:
            ti = t.get("turn_index") or "?"
            u = " ".join(str(t.get("user_text") or "").split())[:140]
            acts = [
                str(a.get("message") or a.get("tool") or "").strip()
                for a in (t.get("actions") or [])
                if isinstance(a, dict) and (a.get("message") or a.get("tool"))
            ]
            r = " ".join(str(t.get("reply") or t.get("error") or "").split())[:160]
            pn = str(t.get("program_name") or "").strip()
            if pn and pn not in progs:
                progs.append(pn)
            act_str = f" -> {'; '.join(acts[:3])}" if acts else ""
            rep_str = f" | {r}" if r else ""
            lines.append(f"- Turn {ti}: {u}{act_str}{rep_str}")
        hdr = f"Compacted context across {len(turns)} earlier turn(s)"
        if progs:
            hdr += f" (programs: {', '.join(progs[:6])})"
        return hdr + ":\n" + "\n".join(lines[-20:])

    def build_model_history(
        self,
        session_id: str,
        *,
        max_recent_turns: int = 24,
        max_chars: int = 48000,
    ) -> list[dict[str, Any]]:
        """Reconstruct Gemini `contents` using latest compaction + recent turns."""
        recs = self.read_session_records(session_id, full=False)
        if not recs:
            return []
        last_comp_idx = -1
        last_comp: dict[str, Any] | None = None
        for i, rec in enumerate(recs):
            if rec.get("type") == "compaction":
                last_comp_idx = i
                last_comp = rec

        turns_after = [r for r in recs[last_comp_idx + 1 :] if r.get("type") in ("turn", "live_turn")]
        history: list[dict[str, Any]] = []
        overflow: list[dict[str, Any]] = []

        if len(turns_after) > max_recent_turns:
            overflow = turns_after[:-max_recent_turns]
            turns_after = turns_after[-max_recent_turns:]

        # Trim oldest turns if total char budget exceeded, folding them into summary prefix
        def _pair_chars(p: tuple[dict[str, Any], dict[str, Any]]) -> int:
            return len(p[0]["parts"][0]["text"]) + len(p[1]["parts"][0]["text"])

        kept_turns = list(turns_after)
        while len(kept_turns) > 4:
            tot = sum(
                _pair_chars(pr)
                for t in kept_turns
                if (pr := self._turn_to_model_pair(t)) is not None
            )
            if tot <= max_chars:
                break
            overflow.append(kept_turns.pop(0))

        summary_chunks: list[str] = []
        if last_comp and str(last_comp.get("summary") or "").strip():
            summary_chunks.append(str(last_comp["summary"]).strip())
        if overflow:
            summary_chunks.append(self._deterministic_summary(overflow))
        if summary_chunks:
            merged_sum = "\n\n".join(summary_chunks)[:8000]
            history.append({"role": "user", "parts": [{"text": f"[Earlier Session Summary]\n{merged_sum}"}]})
            history.append({"role": "model", "parts": [{"text": "Understood — I have the earlier context from this session."}]})

        for t in kept_turns:
            pair = self._turn_to_model_pair(t)
            if pair is not None:
                history.extend(pair)
        return history

    def compact_session(
        self,
        session_id: str,
        *,
        keep_recent: int = 4,
        summarizer: Callable[[str], str] | None = None,
    ) -> dict[str, Any]:
        """Append a compaction summary covering older turns while keeping JSONL lossless."""
        with self._lock:
            recs = self.read_session_records(session_id, full=False)
            last_comp_idx = -1
            prev_summary = ""
            for i, rec in enumerate(recs):
                if rec.get("type") == "compaction":
                    last_comp_idx = i
                    prev_summary = str(rec.get("summary") or "").strip()
            uncompacted = [r for r in recs[last_comp_idx + 1 :] if r.get("type") in ("turn", "live_turn")]
            keep = max(1, int(keep_recent))
            if len(uncompacted) <= keep:
                return {
                    "ok": True,
                    "compacted": 0,
                    "message": f"Session already compact ({len(uncompacted)} turn(s) since last compaction).",
                }
            to_fold = uncompacted[:-keep]
            det_summary = self._deterministic_summary(to_fold)
            if prev_summary:
                raw_block = f"Previous summary:\n{prev_summary}\n\nNewer turns:\n{det_summary}"
            else:
                raw_block = det_summary

            final_summary = raw_block
            if callable(summarizer):
                try:
                    llm_sum = str(summarizer(raw_block) or "").strip()
                    if llm_sum:
                        final_summary = llm_sum
                except Exception:
                    pass

            now = time.time()
            dt = datetime.fromtimestamp(now)
            comp_rec = {
                "type": "compaction",
                "ts": dt.isoformat(timespec="seconds"),
                "ts_hms": dt.strftime("%H:%M:%S"),
                "covered_turns": len(to_fold),
                "keep_recent": keep,
                "summary": _redact_secrets(final_summary),
            }
            self._write_dual_record_locked(session_id, comp_rec)
            idx = self._load_index_locked()
            for s in idx["sessions"]:
                if s.get("id") == session_id:
                    s["compacted_turns"] = int(s.get("compacted_turns") or 0) + len(to_fold)
                    s["updated_at"] = comp_rec["ts"]
                    s["updated_at_ts"] = now
                    break
            self._save_index_locked(idx)
            return {
                "ok": True,
                "compacted": len(to_fold),
                "summary": final_summary,
                "message": f"Compacted {len(to_fold)} earlier turn(s); kept {keep} most recent verbatim.",
            }

    def search_sessions(
        self,
        query: str,
        *,
        limit: int = 15,
        session_id: str | None = None,
    ) -> list[dict[str, Any]]:
        """Search across archived session transcripts cleanly by query keywords."""
        tokens = [t.lower() for t in str(query or "").split() if t.strip()]
        if not tokens:
            return []
        sessions = (
            [self.get_session_meta(session_id)]
            if session_id
            else self.list_sessions(limit=200)
        )
        matches: list[dict[str, Any]] = []
        cap = max(1, min(50, int(limit or 15)))
        for meta in sessions:
            if not meta:
                continue
            sid = str(meta.get("id") or "")
            title = str(meta.get("title") or sid)
            for rec in self.read_session_records(sid, full=False):
                rtype = rec.get("type")
                if rtype not in ("turn", "live_turn", "compaction"):
                    continue
                if rtype == "compaction":
                    blob = f"{title} {rec.get('summary', '')}"
                else:
                    act_txt = " ".join(
                        f"{a.get('tool', '')} {a.get('message', '')}"
                        for a in (rec.get("actions") or [])
                        if isinstance(a, dict)
                    )
                    th_txt = " ".join(str(x) for x in (rec.get("thoughts") or []))
                    blob = " ".join([
                        title,
                        str(rec.get("program_name") or ""),
                        str(rec.get("user_text") or ""),
                        str(rec.get("reply") or ""),
                        str(rec.get("error") or ""),
                        act_txt,
                        th_txt,
                    ])
                low = blob.lower()
                score = sum(low.count(tok) for tok in tokens)
                if all(tok in low for tok in tokens) and score > 0:
                    snippet_src = (
                        str(rec.get("summary") or "")
                        if rtype == "compaction"
                        else f"YOU: {rec.get('user_text', '')} | AI: {rec.get('reply') or rec.get('error', '')}"
                    )
                    matches.append({
                        "session_id": sid,
                        "title": title,
                        "type": rtype,
                        "turn_index": rec.get("turn_index"),
                        "ts": rec.get("ts") or meta.get("updated_at"),
                        "program_name": rec.get("program_name") or meta.get("program_name") or "",
                        "audio_file": rec.get("audio_file"),
                        "snippet": " ".join(snippet_src.split())[:280],
                        "_score": score,
                    })
        matches.sort(key=lambda m: (int(m.pop("_score", 0)), str(m.get("ts") or "")), reverse=True)
        for m in matches:
            m.pop("_score", None)
        return matches[:cap]

    def render_ui_entries(self, session_id: str) -> list[tuple[str, str, str, str]]:
        """Convert persisted session records into `(ts_hms, tag, prefix, text)` UI log entries."""
        entries: list[tuple[str, str, str, str]] = []
        for rec in self.read_session_records(session_id, full=False):
            rtype = rec.get("type")
            hms = str(rec.get("ts_hms") or "")[:8] or "00:00:00"
            if rtype == "compaction":
                cov = rec.get("covered_turns", "?")
                summ = str(rec.get("summary") or "").strip()
                entries.append((hms, "sys", "COMPACT", f"[{cov} older turns] {summ}"))
                continue
            if rtype not in ("turn", "live_turn"):
                continue
            u = str(rec.get("user_text") or "").strip()
            aud = str(rec.get("audio_file") or "").strip()
            if u:
                lbl = f"{u} [{Path(aud).name}]" if aud else u
                entries.append((hms, "user", "YOU", lbl))
            for th in rec.get("thoughts") or []:
                s_th = str(th).strip()
                if s_th:
                    entries.append((hms, "think", "THINK", s_th))
            for act in rec.get("actions") or []:
                if not isinstance(act, dict):
                    continue
                tname = str(act.get("tool") or "").strip()
                if tname:
                    entries.append((hms, "tool", "TOOL", tname))
                amsg = str(act.get("message") or "").strip()
                if amsg:
                    ok_f = bool(act.get("ok", True))
                    entries.append((hms, "ok" if ok_f else "err", "OK" if ok_f else "ERR", amsg))
            if rec.get("cancelled"):
                entries.append((hms, "sys", "STOP", "Request stopped by operator."))
            elif rec.get("error"):
                entries.append((hms, "err", "ERR", str(rec["error"]).strip()))
            elif rec.get("reply"):
                entries.append((hms, "ai", "AI", str(rec["reply"]).strip()))
        return entries
