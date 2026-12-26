#!/usr/bin/env python3
"""Google Gemini API & Live API Two-Path Voice Assistant for ConvoMill LinuxCNC.

Runs off LinuxCNC's real-time servo core (either as an in-process background
worker talking to AiCamBridge / ConsoleCore, or as a standalone HTTP sidecar).

Two voice paths behind Push-to-Talk & Push-to-Live-Talk:
  - Path 1 (Direct Conversational Dictation): Translates operator speech
    directly into shop-standard (`N1, N2, N3...`, single `T<n>`) ConvoMill
    conversational blocks `(0)..(9), (C)` synced live to the classic control CRT & 3D
    viewport, with instant undo.
  - Path 2 (Part Description -> Build123D CAD -> Conversational CAM): Converts
    natural-language part descriptions into parametric Build123D CAD + 3D
    wireframe overlay + deterministically compiled ConvoMill `.dp` CAM staged
    in the AI & CAM Inbox (and optionally loaded into CRT/3D when safe & IDLE).

Hard Safety Invariants:
  - NEVER exposes Cycle Start, Servo Enable, E-Stop, Home, or Jog tools.
  - Operator always visually verifies CRT + 3D preview and presses physical
    CYCLE START.
  - API keys are stored only in env vars or chmod-600 user config and are never
    logged or printed.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import pwd
import re
import shutil
import socket
import ssl
import struct
import subprocess
import sys
import threading
import time
from dataclasses import asdict
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlparse

import requests


sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import folders  # noqa: E402

folders.import_all()

from audio_io import AudioPlayer, AudioRecorder, compute_rms_level  # noqa: E402
import part_features  # noqa: E402
import part_python  # noqa: E402
import plan_change  # noqa: E402
import ai_keys  # noqa: E402
import settings  # noqa: E402
from cad_cam_engine import compile_spec_to_dp, parse_diameter_from_text, tool_word  # noqa: E402
from chat_sessions import ChatSessionStore  # noqa: E402
from console_core import AUTHENTIC_EVENTS  # noqa: E402
from lcnc_backend import load_cad_sidecar, note_request, save_cad_sidecar  # noqa: E402
from dev_agent import (  # noqa: E402
    DEV_AGENT_CONTEXT,
    DEV_TOOL_DECLARATIONS,
    DEV_TOOL_NAMES,
    DevAgentSession,
    execute_dev_tool_call,
)


def _real_user_home() -> Path:
    """Return the persistent user home dir even when run.sh overrides HOME to $T/home."""
    try:
        pw_dir = pwd.getpwuid(os.getuid()).pw_dir
        if pw_dir:
            return Path(pw_dir)
    except Exception:
        pass
    return Path.home()


def _resolve_voice_config_dir() -> Path:
    return settings.voice()


VOICE_CONFIG_DIR = _resolve_voice_config_dir()
VOICE_CONFIG_FILE = VOICE_CONFIG_DIR / "config.json"
VOICE_KEY_FILE = VOICE_CONFIG_DIR / "api_key"

DEFAULT_PTT_MODEL = "gemini-4-neon"
DEFAULT_LIVE_MODEL = "gemini-4-live"
DEFAULT_THINKING_LEVEL = "HIGH"
DEFAULT_VOICE_NAME = "Puck"

DEV_MAX_STEPS = 25
CNC_MAX_STEPS = 5
_CHAT_LOG_LOCK = threading.Lock()


def get_chat_log_path() -> Path:
    """Return path to persistent VOICE / AI chat log (respecting CONVOMILL_VOICE_CONFIG_DIR)."""
    return _resolve_voice_config_dir() / "chat.log"


def append_chat_log_line(tag: str, prefix: str, text: str) -> None:
    """Append one log entry safely to `chat.log` with API-key redaction and size cap."""
    raw = str(text or "").replace("\r", "").strip()
    if not raw:
        return
    clean = ai_keys.hide(raw)
    lbl = str(prefix or tag or "SYS").strip().upper()
    stamp = time.strftime("%Y-%m-%d %H:%M:%S")
    entry = f"[{stamp}] {lbl}: {clean}\n"
    log_p = get_chat_log_path()
    try:
        with _CHAT_LOG_LOCK:
            log_p.parent.mkdir(parents=True, exist_ok=True)
            if log_p.is_file() and log_p.stat().st_size > 512 * 1024:
                data = log_p.read_bytes()[-256 * 1024:]
                nl = data.find(b"\n")
                if nl >= 0:
                    data = data[nl + 1:]
                log_p.write_bytes(data)
            with log_p.open("a", encoding="utf-8") as fh:
                fh.write(entry)
    except OSError:
        pass


def read_recent_chat_log(max_lines: int = 120) -> str:
    """Read up to the last `max_lines` lines from persistent `chat.log`."""
    n = max(1, min(400, int(max_lines or 120)))
    log_p = get_chat_log_path()
    if not log_p.is_file():
        return ""
    try:
        lines = log_p.read_text(encoding="utf-8", errors="replace").splitlines()
        return "\n".join(lines[-n:])
    except OSError:
        return ""


def get_voice_recordings_dir() -> Path:
    """Return persistent directory storing recorded PTT WAV clips (kept across restarts)."""
    return _resolve_voice_config_dir() / "recordings"


def save_ptt_recording(wav_bytes: bytes) -> Path | None:
    """Persist a PTT WAV clip to disk (`chmod 600`) without auto-deleting prior clips."""
    if not wav_bytes:
        return None
    rec_dir = get_voice_recordings_dir()
    try:
        rec_dir.mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(rec_dir, 0o700)
        except OSError:
            pass
        now = time.time()
        stamp = time.strftime("ptt-%Y%m%d-%H%M%S", time.localtime(now))
        ms = int((now % 1.0) * 1000)
        target = rec_dir / f"{stamp}-{ms:03d}.wav"
        idx = 1
        while target.exists():
            target = rec_dir / f"{stamp}-{ms:03d}-{idx}.wav"
            idx += 1
        target.write_bytes(wav_bytes)
        try:
            os.chmod(target, 0o600)
        except OSError:
            pass
        return target
    except OSError:
        return None


def list_ptt_recordings(limit: int = 50) -> list[Path]:
    """List saved PTT WAV clips sorted newest-first."""
    rec_dir = get_voice_recordings_dir()
    if not rec_dir.is_dir():
        return []
    try:
        entries = [p for p in rec_dir.iterdir() if p.is_file() and p.suffix.lower() == ".wav"]
        entries.sort(key=lambda p: (p.stat().st_mtime_ns, p.name), reverse=True)
        return entries[: max(1, int(limit or 50))]
    except OSError:
        return []

PTT_MODEL_PRESETS = (
    "gemini-4-neon",
    "gemini-3.5-flash",
    "gemini-3.6-flash",
    "gemini-3.5-flash-lite",
)
LIVE_MODEL_PRESETS = (
    "gemini-4-live",
    "gemini-3.8-live",
    "gemini-3.1-flash-live-preview",
)
_RETIRED_PTT_MODELS = {"gemini-2.5-flash", "gemini-2.5-flash-lite"}
_RETIRED_LIVE_MODELS = {
    "gemini-2.5-flash-native-audio-preview-12-2025",
    "gemini-2.5-flash-native-audio-preview-09-2025",
}

LIVE_WS_HOST = "generativelanguage.googleapis.com"
LIVE_WS_PATH = "/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent"
REST_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"


def load_voice_config() -> dict[str, Any]:
    defaults: dict[str, Any] = {
        "ptt_model": DEFAULT_PTT_MODEL,
        "live_model": DEFAULT_LIVE_MODEL,
        "thinking_level": DEFAULT_THINKING_LEVEL,
        "voice_name": DEFAULT_VOICE_NAME,
        "path_mode": "auto",
        "auto_load_cad": True,
        "local_fallback": True,
        "ptt_tap_mode": False,
        "ui_scale": "auto",
        "ai_provider": "gemini",       # or "claude": claude_client.py, or "claude_key": claude_key.py
        "claude_key_model": "",
        "claude_model": "",
        "claude_effort": "",
    }
    if VOICE_CONFIG_FILE.is_file():
        try:
            loaded = json.loads(VOICE_CONFIG_FILE.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                defaults.update(loaded)
        except Exception:
            pass
    if str(defaults.get("ptt_model") or "").strip() in _RETIRED_PTT_MODELS:
        defaults["ptt_model"] = DEFAULT_PTT_MODEL
    if str(defaults.get("live_model") or "").strip() in _RETIRED_LIVE_MODELS:
        defaults["live_model"] = DEFAULT_LIVE_MODEL
    tl = str(defaults.get("thinking_level") or DEFAULT_THINKING_LEVEL).strip().upper()
    defaults["thinking_level"] = tl if tl in ("HIGH", "MEDIUM", "LOW", "DEFAULT") else DEFAULT_THINKING_LEVEL
    return defaults


def save_voice_config(cfg: dict[str, Any]) -> None:
    VOICE_CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    tl = str(cfg.get("thinking_level") or DEFAULT_THINKING_LEVEL).strip().upper()
    if tl not in ("HIGH", "MEDIUM", "LOW", "DEFAULT"):
        tl = DEFAULT_THINKING_LEVEL
    safe = {
        "ptt_model": str(cfg.get("ptt_model") or DEFAULT_PTT_MODEL).strip(),
        "live_model": str(cfg.get("live_model") or DEFAULT_LIVE_MODEL).strip(),
        "thinking_level": tl,
        "voice_name": str(cfg.get("voice_name") or DEFAULT_VOICE_NAME).strip(),
        "path_mode": str(cfg.get("path_mode") or "auto").strip().lower(),
        "auto_load_cad": bool(cfg.get("auto_load_cad", True)),
        "local_fallback": bool(cfg.get("local_fallback", True)),
        "ptt_tap_mode": bool(cfg.get("ptt_tap_mode", False)),
        "ui_scale": str(cfg.get("ui_scale") or "auto").strip().lower(),
        "ai_provider": cfg["ai_provider"] if cfg.get("ai_provider") in ("claude", "claude_key") else "gemini",
        "claude_key_model": str(cfg.get("claude_key_model") or "").strip(),
        "claude_model": str(cfg.get("claude_model") or "").strip(),
        "claude_effort": str(cfg.get("claude_effort") or "").strip(),
    }
    VOICE_CONFIG_FILE.write_text(json.dumps(safe, indent=2) + "\n", encoding="utf-8")


def resolve_gemini_api_key() -> str:
    """Resolve Gemini API key from env or chmod-600 key file without ever logging it."""
    return ai_keys._note(ai_keys.from_env("gemini") or ai_keys.read_private(VOICE_KEY_FILE))


def save_gemini_api_key(api_key: str) -> None:
    VOICE_CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    clean = (api_key or "").strip()
    if not clean:
        if VOICE_KEY_FILE.exists():
            VOICE_KEY_FILE.unlink()
        return
    ai_keys.write_private(VOICE_KEY_FILE, ai_keys._note(clean) + "\n")


GEMINI_TOOL_DECLARATIONS: list[dict[str, Any]] = [
    {
        "name": "insert_conversational_block",
        "description": (
            "Path 1: Insert an authentic ConvoMill conversational event block "
            "(0=Position/Drill, 1=Linear, 2=Arc, 3=Frame Mill, 4=Circle Mill, "
            "5=Bolt Circle, 6=Repeat, 7=Subroutine, 8=Dwell, 9=M-Function/Tool, "
            "C=Cavity, E=EIA, R=Rotate, S=SetUp, T=Text, X=Extended Cycle G1..G19) into the live program "
            "using standard 1,2,3... numbering (or .5 midpoint between blocks)."
        ),
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "event_id": {
                    "type": "STRING",
                    "description": "Single character ConvoMill event ID: 0,1,2,3,4,5,6,7,8,9,C,E,G,R,S,T,X",
                },
                "fields": {
                    "type": "OBJECT",
                    "description": "Map of uppercase ConvoMill word letter to string value, e.g. {'X':'3.0','Y':'2.0','Z':'-0.5','R':'0.25','G':'7','K':'0.1','F':'12'}",
                },
                "after_seq": {
                    "type": "STRING",
                    "description": "Optional N-number to insert after (or 'auto' to insert before trailing M5/M30)",
                },
            },
            "required": ["event_id", "fields"],
        },
    },
    {
        "name": "edit_conversational_block",
        "description": "Path 1: Edit/merge fields on an existing conversational block in the live program.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "target_seq": {
                    "type": "STRING",
                    "description": "Target N-number such as '5' or '5.5' (omit for currently selected block)",
                },
                "fields": {
                    "type": "OBJECT",
                    "description": "Fields to set or update; pass empty string to clear a word",
                },
            },
            "required": ["fields"],
        },
    },
    {
        "name": "delete_conversational_block",
        "description": "Path 1: Delete a block by N-number from the live conversational program.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "target_seq": {"type": "STRING", "description": "N-number to delete, e.g. '5'"},
            },
            "required": ["target_seq"],
        },
    },
    {
        "name": "undo_last_edit",
        "description": "Undo the most recent voice/AI edit to the conversational program.",
        "parameters": {"type": "OBJECT", "properties": {}},
    },
    {
        "name": "renumber_program",
        "description": "Renumber all blocks in the live conversational program cleanly to N1, N2, N3... while updating Repeat/Subroutine references.",
        "parameters": {"type": "OBJECT", "properties": {}},
    },
    {
        "name": "switch_crt_screen",
        "description": "Switch the classic control CRT display to a safe non-motion screen (PROGRAM, EDIT, AUTO, GRAPHICS, TOOLS, CATALOG, SETUP, JOG).",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "mode": {"type": "STRING", "description": "Screen name such as PROGRAM or GRAPHICS"},
            },
            "required": ["mode"],
        },
    },
    part_python.DECLARATION,
    plan_change.DECLARATION,
    {
        "name": "generate_cad_and_cam_part",
        "description": (
            "Path 2: Generate a Build123D 3D CAD model + 3D wireframe preview + "
            "complete ConvoMill conversational CAM program staged into the AI/CAM inbox "
            "from a structured part specification."
        ),
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "part_spec": {
                    "type": "OBJECT",
                    "description": part_features.FORMAT,
                },
                "auto_load": {
                    "type": "BOOLEAN",
                    "description": "Optional override to also load into CNC if machine is IDLE and within limits",
                },
            },
            "required": ["part_spec"],
        },
    },
    {
        "name": "write_dp_program",
        "description": (
            "Write ANY complete custom ConvoMill conversational .dp program from scratch "
            "(face milling, corner holes, Extended Cycles Event (X) G1..G19, subroutines, loops; "
            "prefer built-in conversational/Extended Cycles over raw (E) EIA G-code whenever applicable), "
            "validate it through the translator, save it to the Catalog, and open it immediately in the CRT."
        ),
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "prog_name": {"type": "STRING", "description": "Short uppercase program ID, e.g. BLOCKFACE"},
                "dp_text": {
                    "type": "STRING",
                    "description": (
                        "Complete ConvoMill conversational text starting with (<NAME>), numbered N1(...)$, ..., and ending with END. "
                        "Single T-code mode is active; the shop prefers all applicable words explicit on (3)/(4), and Event (X) built-in cycles over raw (E) EIA."
                    ),
                },
                "units": {"type": "STRING", "description": "'inch' (default) or 'mm'"},
                "auto_open": {"type": "BOOLEAN", "description": "Immediately open in CRT PROGRAM mode (default True)"},
            },
            "required": ["prog_name", "dp_text"],
        },
    },
    {
        "name": "lookup_builtin_cycles",
        "description": (
            "Look up built-in ConvoMill Extended Cycles (Event X G1..G19+) and classic cycle templates "
            "(Events 3/4/5/C) with exact ConvoMill word letters, defaults, and shop presets (including "
            "standard NPT pipe threads 1/8..1\" G19 and straight helical thread milling G14). "
            "ALWAYS call this before writing specialty features or considering raw (E) EIA G-code."
        ),
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "query": {
                    "type": "STRING",
                    "description": "Optional keyword, G-code, or thread/feature name (e.g. 'NPT', 'thread', 'G19', 'slot', 'bowl'); omit or '' to list all built-in cycles.",
                },
            },
        },
    },
    {
        "name": "list_catalog_programs",
        "description": (
            "List built-in default and saved .dp/.ngc programs in the Catalog (optionally filtered by keyword) "
            "so you can check or reuse existing programs before writing a new one."
        ),
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "query": {
                    "type": "STRING",
                    "description": "Optional filename/keyword filter (e.g. 'npt', 'helix', 'frame'); omit or '' to list all.",
                },
            },
        },
    },
    {
        "name": "open_catalog_program",
        "description": "Find and open a saved .dp/.ngc program from the Catalog into the CRT editor and (when IDLE) load it into LinuxCNC for 3D preview & dry run.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "name": {"type": "STRING", "description": "Program filename or partial name (e.g. 'ALU2X2FD' or 'frame_mill.dp')"},
                "load_to_cnc": {"type": "BOOLEAN", "description": "Also load into LinuxCNC when IDLE (default True)"},
            },
            "required": ["name"],
        },
    },
    {
        "name": "run_graphics_dry_run",
        "description": "Switch the CRT to GRAPHICS mode and start the pure software dry-run toolpath simulation on screen (NO physical machine or spindle motion).",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "view": {"type": "STRING", "description": "Graphics view plane: 'ISO' (default), 'XY', 'XZ', or 'YZ'"},
                "single_block": {"type": "BOOLEAN", "description": "Step one block at a time (default False)"},
            },
        },
    },
    {
        "name": "search_past_sessions",
        "description": "Search across all archived past voice/text chat sessions by keyword (part name, thread size, tool, program, or question).",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "query": {"type": "STRING", "description": "Search keywords (e.g. 'NPT thread', 'MOUNT_PL', 'brass plate')"},
                "limit": {"type": "INTEGER", "description": "Maximum matches to return (default 8, max 25)"},
            },
            "required": ["query"],
        },
    },
    {
        "name": "read_past_session",
        "description": "Read turns and summaries from a specific archived chat session ID found via search_past_sessions.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "session_id": {"type": "STRING", "description": "Session ID to inspect"},
                "max_turns": {"type": "INTEGER", "description": "Maximum recent records to return (default 12, max 30)"},
            },
            "required": ["session_id"],
        },
    },
    {
        "name": "answer_operator_question",
        "description": "Reply to an informational shop question (tool diameter, current WCS, block meaning) without modifying machine state.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "answer": {"type": "STRING", "description": "Concise verbal/text answer"},
            },
            "required": ["answer"],
        },
    },
]

for _decl in GEMINI_TOOL_DECLARATIONS:
    _params = _decl.setdefault("parameters", {"type": "OBJECT", "properties": {}})
    _props = _params.setdefault("properties", {})
    _props.setdefault(
        "spoken_transcript",
        {
            "type": "STRING",
            "description": "When the operator spoke audio, exact verbatim transcript of what they said.",
        },
    )


def _allowed_tool_names(path_mode: str, *, dev_mode: bool = False) -> list[str]:
    m = (path_mode or "auto").strip().lower()
    if m == "dictate":
        names = [
            "insert_conversational_block",
            "edit_conversational_block",
            "delete_conversational_block",
            "undo_last_edit",
            "renumber_program",
            "switch_crt_screen",
            "lookup_builtin_cycles",
            "list_catalog_programs",
            "open_catalog_program",
            "run_graphics_dry_run",
            "search_past_sessions",
            "read_past_session",
            "answer_operator_question",
        ]
    elif m == "cad_cam":
        names = [
            "generate_cad_and_cam_part",
            "model_part",
            "change_plan",
            "write_dp_program",
            "lookup_builtin_cycles",
            "list_catalog_programs",
            "open_catalog_program",
            "run_graphics_dry_run",
            "undo_last_edit",
            "switch_crt_screen",
            "search_past_sessions",
            "read_past_session",
            "answer_operator_question",
        ]
    else:
        names = [d["name"] for d in GEMINI_TOOL_DECLARATIONS]
    if dev_mode:
        names = list(names) + [d["name"] for d in DEV_TOOL_DECLARATIONS]
    return names


class _BridgeProxy:
    """Uniform access to machine context & actions via in-process bridge OR HTTP."""

    def __init__(self, *, bridge=None, core=None, ai_url: str = "http://127.0.0.1:8074"):
        self.bridge = bridge
        self.core = core if core is not None else getattr(bridge, "core", None)
        self.ai_url = ai_url.rstrip("/")
        self.request: dict | None = None        # what the turn under way was asked
        self.model: dict | None = None          # a part model_part gave, until a page takes it
        self.loaded: Callable[[], dict | None] | None = None        # what is kept with the program that is loaded, from whoever knows that better than the control's own name for it (server.py)
        self.plan: dict | None = None           # another way to cut the loaded one, from change_plan, until a page takes it

    def get_context(self) -> dict[str, Any]:
        if self.bridge is not None:
            backend = self.bridge.backend
            st = backend.poll()
            out = getattr(backend, "tools_out", set)()              # what this shop has not got is not offered
            mills = getattr(backend, "mills_are", str)()             # (end mills whose words don't say what they are made of)
            tools = [{**asdict(t), "edge": mills} for t in backend.read_tool_table() if int(t.tool) not in out]
            blocks_snap = self.core.program_blocks_snapshot() if self.core is not None else {}
            cad_info = (self.loaded() if self.loaded else None) or self.bridge.get_cad_preview()
            if cad_info is None:
                pname = str((blocks_snap or {}).get("prog_name") or st.program_file or "")
                if pname:
                    cad_info = backend.find_cad_sidecar_for_title(pname)
            cad_summary = None
            if isinstance(cad_info, dict):
                cad_summary = {
                    "name": cad_info.get("name"),
                    "material": cad_info.get("material"),
                    "units": cad_info.get("units"),
                    "python": str(cad_info.get("part_script") or "")[:8000],
                    "origin": cad_info.get("origin"),
                    "stock": cad_info.get("stock"),
                }
            return {
                "state": {
                    "interp_state": st.interp_state,
                    "g5x_index": st.g5x_index,
                    "tool_in_spindle": st.tool_in_spindle,
                    "program_file": st.program_file,
                },
                "tools": tools,
                "program": blocks_snap,
                "cad": cad_summary,
                "plan": plan_change.now(cad_info, tools),
            }
        ctx: dict[str, Any] = {"state": {}, "tools": [], "program": {}}
        for key, ep in (("state", "/api/v1/state"), ("tools", "/api/v1/tools"), ("program", "/api/v1/program/blocks")):
            try:
                r = requests.get(self.ai_url + ep, timeout=2.0)
                if r.ok:
                    data = r.json()
                    ctx[key] = data.get("tools", []) if key == "tools" else data
            except Exception:
                pass
        return ctx

    def program_edit(self, payload: dict[str, Any]) -> dict[str, Any]:
        if self.core is not None:
            res = self.core.apply_program_edit(
                str(payload.get("action", "")),
                event_id=str(payload.get("event_id", "")),
                fields=payload.get("fields"),
                after_seq=payload.get("after_seq"),
                target_seq=payload.get("target_seq"),
                blocks=payload.get("blocks"),
                prog_name=payload.get("prog_name"),
                units=payload.get("units"),
                crt_mode=payload.get("crt_mode"),
                focus_crt=bool(payload.get("focus_crt", True)),
                auto_load=bool(payload.get("auto_load", True)),
                source=str(payload.get("source", "voice")),
            )
            if self.bridge is not None and res.get("ok"):
                with self.bridge.inbox._lock:
                    self.bridge.inbox._log(f"VOICE {res.get('message', '')}")
                self.bridge.inbox._notify()
            return res
        r = requests.post(self.ai_url + "/api/v1/program/edit", json=payload, timeout=5.0)
        return r.json()

    def program_undo(self) -> dict[str, Any]:
        if self.core is not None:
            res = self.core.undo_program_edit(auto_load=True)
            if self.bridge is not None and res.get("ok"):
                with self.bridge.inbox._lock:
                    self.bridge.inbox._log("VOICE UNDO")
                self.bridge.inbox._notify()
            return res
        r = requests.post(self.ai_url + "/api/v1/program/undo", json={"auto_load": True}, timeout=5.0)
        return r.json()

    def set_cad_preview(self, preview: dict[str, Any] | None) -> dict[str, Any]:
        if self.bridge is not None:
            self.bridge.set_cad_preview(preview)
            if preview is None:
                return {"ok": True, "cleared": True}
            return {"ok": True, "name": preview.get("name", "CAD"), "edge_count": len(preview.get("edges", []))}
        body = {"clear": True} if preview is None else preview
        r = requests.post(self.ai_url + "/api/v1/cad/preview", json=body, timeout=5.0)
        return r.json()

    def upload_cam(self, *, name: str, text: str, source: str = "voice-cad", auto_load: bool = False, units: str = "inch") -> dict[str, Any]:
        if self.bridge is not None:
            ok, job, msg = self.bridge.inbox.submit_program(
                text=text, name=name, source=source, auto_load=auto_load, units=units
            )
            return {"ok": ok, "message": msg, "job": job.summary_dict() if job else None}
        r = requests.post(
            self.ai_url + "/api/v1/cam/upload",
            json={"name": name, "text": text, "source": source, "auto_load": auto_load, "units": units},
            timeout=5.0,
        )
        return r.json()

    def max_rpm(self) -> float:
        """The spindle's top speed from the machine's INI; 0: not given."""
        try:
            text = Path(self.bridge.backend.ini_path).read_text(encoding="utf-8", errors="replace")
        except (AttributeError, OSError, TypeError):
            return 0
        m = re.search(r"^\[SPINDLE_0\][^\[]*?^\s*MAX_FORWARD_VELOCITY\s*=\s*(\d+)", text, re.M | re.S)
        return float(m.group(1)) if m else 0

    def spindle(self) -> dict | None:
        """What the spindle can do ({hp, full, low}, server.py); None: nobody has said."""
        return getattr(getattr(self.bridge, "backend", None), "spindle_is", lambda: None)()

    def own_name(self, spec: dict, made: dict, tools: Any) -> dict:
        """A program's name has 8 letters. Another part that begins with the same ones is not overwritten: it gets a number."""
        backend = getattr(self.bridge, "backend", None)
        if backend is None or not hasattr(backend, "find_cad_sidecar_for_title"):
            return made
        base, name = made["prog_name"], made["prog_name"]
        there = {p.stem.upper() for p in backend.list_catalog()} if hasattr(backend, "list_catalog") else set()
        for i in range(2, 100):
            old = backend.find_cad_sidecar_for_title(name) or {}
            # a program without a part of its own is somebody's, or an old one: not written over under a number that was made up here
            if old.get("full_name") == made["full_name"] or (not old.get("full_name") and (name == base or name.upper() not in there)):
                break
            name = f"{base[:8 - len(str(i))]}{i}"
        if name == base:
            return made
        out = compile_spec_to_dp({**spec, "name": name}, tools, max_rpm=self.max_rpm(), spindle=self.spindle())
        return {**out, "full_name": made["full_name"], "warnings": [f"{base} is another part's program: this one is {name}", *out["warnings"]]}

    def _catalog_dir(self) -> Path:
        explicit_dir = getattr(getattr(self.bridge, "backend", None), "_explicit_program_dir", None)
        return Path(explicit_dir) if explicit_dir is not None else _resolve_voice_config_dir() / "programs"

    def catalog_files(self, name: str) -> list[tuple[Path, bytes]]:
        """The program of this name and what belongs to it, as they are now."""
        out = []
        for path in (self._catalog_dir() / f"{name}.dp", self._catalog_dir() / f"{name}.cad.json") if self.bridge is not None else ():
            try:
                out.append((path, path.read_bytes()))
            except OSError:
                pass
        return out

    def save_to_catalog(self, name: str, dp_text: str) -> Path | None:
        """Persist generated .dp program to writable Catalog folder so CRT CATALOG lists it."""
        if self.bridge is None:
            return None
        cat_dir = self._catalog_dir()
        stem = re.sub(r"[^A-Za-z0-9_-]", "", Path(name).stem.upper())[:16] or "AIGEN"
        target = cat_dir / f"{stem}.dp"
        try:
            cat_dir.mkdir(parents=True, exist_ok=True)
            target.write_text(dp_text, encoding="utf-8")
            return target
        except OSError:
            return None

    def open_dp_in_crt(self, prog_name: str, dp_text: str, *, load_to_cnc: bool = True) -> dict[str, Any]:
        """Parse generated .dp program and open it immediately in CRT PROGRAM mode."""
        from console_core import _parse_dp_blocks

        pname, blks = _parse_dp_blocks(dp_text)
        return self.program_edit({
            "action": "replace_all",
            "prog_name": pname or prog_name,
            "units": "inch",         # as the control starts; an mm program switches itself, as it does from the catalog
            "blocks": [{"event_id": b.event_id, "fields": b.fields, "seq": b.seq, "extra_words": b.extra_words, "deleted": b.deleted, "event_slash": b.event_slash} for b in blks],
            "focus_crt": True,
            "auto_load": bool(load_to_cnc),
            "source": "voice-cad",
        })

    def list_catalog(self, query: str = "") -> dict[str, Any]:
        """List built-in and saved .dp/.ngc programs in the Catalog, optionally filtered by keyword."""
        q = (query or "").strip().lower()
        names: list[str] = []
        if self.bridge is not None:
            names = [p.name for p in self.bridge.backend.list_catalog()]
        elif self.core is not None and getattr(self.core, "backend", None) is not None:
            names = [p.name for p in self.core.backend.list_catalog()]
        else:
            try:
                r = requests.get(self.ai_url + "/api/v1/catalog", timeout=2.0)
                if r.ok:
                    data = r.json()
                    names = [str(c.get("name", "")) for c in (data.get("catalog") or []) if c.get("name")]
            except Exception:
                pass
        if q:
            tokens = [t for t in re.split(r"[\s_\-]+", q) if t]
            matched = [n for n in names if all(tok in n.lower() for tok in tokens)]
        else:
            matched = list(names)
        capped = matched[:40]
        msg = (
            f"Found {len(matched)} catalog program(s)" + (f" matching '{query}'" if query else "") + "."
            if matched
            else (f"No catalog programs matching '{query}'." if query else "Catalog is empty.")
        )
        return {"ok": True, "count": len(matched), "programs": capped, "message": msg}

    def open_catalog_program(self, name: str, *, load_to_cnc: bool = True) -> dict[str, Any]:
        """Find a program by name/stem in the Catalog, open in CRT PROGRAM mode, and load to CNC if IDLE."""
        q = (name or "").strip()
        if not q:
            return {"ok": False, "message": "Catalog open requires a program name."}
        q_low = q.lower()
        q_stem = Path(q_low).stem
        if self.bridge is None:
            return {"ok": False, "message": "Catalog bridge unavailable in standalone mode."}
        backend = self.bridge.backend
        files = backend.list_catalog()
        match = None
        for p in files:
            if p.name.lower() == q_low or p.stem.lower() == q_stem:
                match = p
                break
        if match is None:
            subs = [p for p in files if q_stem in p.stem.lower() or q_low in p.name.lower()]
            if subs:
                match = subs[0]
        if match is None:
            sample = ", ".join(p.name for p in files[:6])
            return {"ok": False, "message": f"Catalog program '{name}' not found (examples: {sample})."}

        opened_crt = False
        if self.core is not None and match.suffix.lower() == ".dp":
            opened_crt = bool(self.core._open_catalog_file_for_edit(match))
        self.set_cad_preview(load_cad_sidecar(match))
        loaded_cnc = False
        load_note = ""
        if load_to_cnc:
            st = backend.poll()
            if st.interp_state == "IDLE":
                ok_ld, msg_ld = backend.load_program_file(match)
                loaded_cnc = bool(ok_ld)
                load_note = msg_ld
                if ok_ld and self.core is not None and match.suffix.lower() != ".dp":
                    self.core.sync_from_backend_program()
                    self.core._set_mode("AUTO")
            else:
                load_note = f"machine busy ({st.interp_state})"
        if self.core is not None:
            self.core.notify_change()
        parts = [f"Opened {match.name} in CRT" if opened_crt else f"Selected {match.name}"]
        if loaded_cnc:
            parts.append("loaded to CNC")
        elif load_note:
            parts.append(load_note)
        return {
            "ok": bool(opened_crt or loaded_cnc),
            "path": str(match),
            "opened_in_crt": opened_crt,
            "loaded_to_cnc": loaded_cnc,
            "message": " & ".join(parts),
        }

    def run_graphics_dry_run(self, *, view: str = "ISO", single_block: bool = False) -> dict[str, Any]:
        """Run safe software-only GRAPHICS dry-run simulation on screen (no physical machine motion)."""
        if self.core is None:
            return {"ok": False, "message": "Dry-run simulation requires active CRT core."}
        backend = self.bridge.backend if self.bridge is not None else self.core.backend
        v = (view or "ISO").strip().upper()
        if v not in ("ISO", "XY", "XZ", "YZ"):
            v = "ISO"
        st = backend.poll()
        pinfo = backend.program_info()
        cur_title = str(pinfo.get("title") or "").strip().upper().rstrip(".DP")
        want_title = str(self.core.prog_name or "").strip().upper().rstrip(".DP")
        if self.core.prog_blocks and st.interp_state == "IDLE" and (
            not pinfo.get("segments") or cur_title != want_title
        ):
            backend.load_program_text(self.core._current_dp_text(), name=f"{self.core.prog_name}.DP")
        with self.core._lock:
            self.core.iso_assist = False
            self.core.gfx_view = v
            self.core._set_mode("GRAPHICS")
        started = self.core.start_dry_run(single_block=bool(single_block), notify=True)
        if started:
            return {
                "ok": True,
                "view": v,
                "message": f"Started GRAPHICS ({v}) software dry run on CRT & 3D preview (no physical motion).",
            }
        return {"ok": False, "message": "Dry run could not start — load or create a valid program first."}


from dataclasses import dataclass as _dataclass


@_dataclass(frozen=True)
class _BuiltinParamSpec:
    key: str
    label: str
    default: str
    kind: str = "len"
    choices: tuple[tuple[str, str], ...] = ()
    hint: str = ""


@_dataclass(frozen=True)
class _BuiltinCyclePreset:
    name: str
    tool_num: int
    rpm: int
    values: dict[str, str]


@_dataclass(frozen=True)
class _BuiltinCycleSpec:
    cycle_id: str
    category: str
    title: str
    badge: str
    event_id: str
    g_code: int | None
    description: str
    default_tool: int
    default_rpm: int
    word_map: tuple[tuple[str, str], ...]
    params: tuple[_BuiltinParamSpec, ...]
    presets: tuple[_BuiltinCyclePreset, ...]
    pre_move_xy: tuple[str, str, str] | None = None


def _bp(
    key: str,
    label: str,
    default: str,
    kind: str = "len",
    choices: tuple[tuple[str, str], ...] = (),
    hint: str = "",
) -> _BuiltinParamSpec:
    return _BuiltinParamSpec(key=key, label=label, default=default, kind=kind, choices=choices, hint=hint)


_CLASSIC_CYCLE_BY_ID: dict[str, _BuiltinCycleSpec] = {
    "c_cavity_swept": _BuiltinCycleSpec(
        cycle_id="c_cavity_swept",
        category="3D Bowls & Cones",
        title="Swept Cavity Trough (Event C)",
        badge="C G8/G9",
        event_id="C",
        g_code=None,
        description="Authentic ConvoMill Event (C) swept semicircular/tapered cavity (G8 concave or G9 convex ridge).",
        default_tool=3,
        default_rpm=2400,
        pre_move_xy=("sx", "sy", "zref"),
        word_map=(
            ("mode", "G"), ("r_start", "R"), ("r_end", "D"), ("length", "L"), ("inc", "I"),
            ("s_start", "S"), ("s_end", "T"), ("b_start", "J"), ("b_end", "K"),
            ("a_start", "A"), ("a_end", "B"), ("rot", "C"), ("feed", "F"),
        ),
        params=(
            _bp("sx", "Start X", "0"),
            _bp("sy", "Start Y", "-1.0"),
            _bp("zref", "Ref Surface Z", "0.1", "z"),
            _bp("mode", "Cycle Mode", "8", "choice", (("8", "8 - Concave Cavity"), ("9", "9 - Convex Ridge"))),
            _bp("r_start", "Start Radius", "0.6"),
            _bp("r_end", "End Radius", "0.4"),
            _bp("length", "Length Along Y", "2.0"),
            _bp("inc", "Step Increment", "0.2"),
            _bp("a_start", "Start Angle", "0", "deg"),
            _bp("a_end", "End Angle", "180", "deg"),
            _bp("s_start", "Side Shift S", "0"),
            _bp("s_end", "Side Shift T", "0"),
            _bp("b_start", "Bot Shift J", "0"),
            _bp("b_end", "Bot Shift K", "0"),
            _bp("rot", "Axis Rot C", "0", "deg"),
            _bp("feed", "Cut Feed", "22", "feed"),
        ),
        presets=(
            _BuiltinCyclePreset(
                "Tapered Concave Trough (G8)", 3, 2400,
                {"sx": "0", "sy": "-1.0", "zref": "0.1", "mode": "8", "r_start": "0.6", "r_end": "0.4", "length": "2.0", "inc": "0.2", "a_start": "0", "a_end": "180", "s_start": "0", "s_end": "0", "b_start": "0", "b_end": "0", "rot": "0", "feed": "22"},
            ),
            _BuiltinCyclePreset(
                "Convex Arch Ridge (G9)", 3, 2400,
                {"sx": "0", "sy": "-0.8", "zref": "0.2", "mode": "9", "r_start": "0.5", "r_end": "0.5", "length": "1.6", "inc": "0.25", "a_start": "0", "a_end": "180", "s_start": "0.05", "s_end": "0.05", "b_start": "0.05", "b_end": "0.05", "rot": "0", "feed": "20"},
            ),
        ),
    ),
    "std_frame_pocket": _BuiltinCycleSpec(
        cycle_id="std_frame_pocket",
        category="Facing, Bosses & Pockets",
        title="Frame Mill G7 Pocket (Event 3)",
        badge="3 G7",
        event_id="3",
        g_code=None,
        description="Authentic ConvoMill Event (3) Frame Mill with lower-left start, G7 center-outward pocketing, & finish allowance.",
        default_tool=3,
        default_rpm=2800,
        pre_move_xy=("sx", "sy", "r2"),
        word_map=(
            ("w", "X"), ("h", "Y"), ("cr", "R"), ("z", "Z"), ("r1", "W"), ("r2", "O"),
            ("crc", "C"), ("dir", "D"), ("g", "G"), ("peck", "K"), ("fp", "P"),
            ("fin", "L"), ("feed", "F"),
        ),
        params=(
            _bp("sx", "Lower-Left X", "0"),
            _bp("sy", "Lower-Left Y", "0"),
            _bp("w", "Frame Length X", "2.5"),
            _bp("h", "Frame Width Y", "1.8"),
            _bp("cr", "Corner Radius", "0.25"),
            _bp("z", "Depth Z", "-0.25", "z"),
            _bp("r1", "Ref Plane 1", "0.1", "z"),
            _bp("r2", "Clearance O", "0.5", "z"),
            _bp("crc", "Cutter Comp", "1", "choice", (("1", "1 - Comp Left"), ("2", "2 - Comp Right"), ("0", "0 - Center"))),
            _bp("dir", "Direction", "0", "choice", (("0", "0 - CW"), ("1", "1 - CCW"))),
            _bp("g", "Pocket G", "7", "choice", (("7", "7 - Pocket Mill"), ("0", "0 - Contour Only"))),
            _bp("peck", "Z Peck Step", "0.125"),
            _bp("fp", "Plunge Feed", "6", "feed"),
            _bp("fin", "Finish Stock", "0.01"),
            _bp("feed", "Cut Feed", "15", "feed"),
        ),
        presets=(
            _BuiltinCyclePreset(
                "2.5x1.8 G7 Pocket (In Climb)", 3, 2800,
                {"sx": "0", "sy": "0", "w": "2.5", "h": "1.8", "cr": "0.25", "z": "-0.25", "r1": "0.1", "r2": "0.5", "crc": "1", "dir": "1", "g": "7", "peck": "0.125", "fp": "6", "fin": "0.01", "feed": "15"},
            ),
            _BuiltinCyclePreset(
                "4x3 Outside Profile (D1 C2)", 7, 2200,
                {"sx": "0", "sy": "0", "w": "4.0", "h": "3.0", "cr": "0.3", "z": "-0.1", "r1": "0.1", "r2": "0.5", "crc": "2", "dir": "1", "g": "0", "peck": "0.05", "fp": "6", "fin": "0.005", "feed": "20"},
            ),
        ),
    ),
    "std_circle_helix": _BuiltinCycleSpec(
        cycle_id="std_circle_helix",
        category="Facing, Bosses & Pockets",
        title="Circle Mill Pocket (Event 4)",
        badge="4 G7",
        event_id="4",
        g_code=None,
        description="Authentic ConvoMill Event (4) Circle Mill supporting G7 concentric pocketing and plunge control.",
        default_tool=5,
        default_rpm=2400,
        word_map=(
            ("cx", "X"), ("cy", "Y"), ("rad", "R"), ("z", "Z"), ("r1", "W"), ("r2", "O"),
            ("crc", "C"), ("dir", "D"), ("g", "G"), ("peck", "K"),
            ("feed", "F"), ("fp", "P"), ("fin", "L"),
        ),
        params=(
            _bp("cx", "Center X", "1.5"),
            _bp("cy", "Center Y", "1.5"),
            _bp("rad", "Part Radius", "1.0"),
            _bp("z", "Depth Z", "-0.25", "z"),
            _bp("r1", "Ref Plane 1", "0.1", "z"),
            _bp("r2", "Clearance O", "0.5", "z"),
            _bp("crc", "Cutter Comp", "1", "choice", (("1", "1 - Comp Left"), ("2", "2 - Comp Right"), ("0", "0 - Center"))),
            _bp("dir", "Direction", "0", "choice", (("0", "0 - CW"), ("1", "1 - CCW"))),
            _bp("g", "Pocket G", "7", "choice", (("7", "7 - Pocket Mill"), ("0", "0 - Contour Only"))),
            _bp("peck", "Z Peck Step", "0.1"),
            _bp("feed", "Cut Feed", "16", "feed"),
            _bp("fp", "Plunge Feed", "8", "feed"),
            _bp("fin", "Finish Stock", "0.005"),
        ),
        presets=(
            _BuiltinCyclePreset(
                "2.0in G7 Pocket (In Climb)", 5, 2400,
                {"cx": "1.5", "cy": "1.5", "rad": "1.0", "z": "-0.25", "r1": "0.1", "r2": "0.5", "crc": "1", "dir": "1", "g": "7", "peck": "0.1", "feed": "16", "fp": "8", "fin": "0.005"},
            ),
            _BuiltinCyclePreset(
                "1.25in Bearing Bore (Inside)", 3, 2800,
                {"cx": "0", "cy": "0", "rad": "0.625", "z": "-0.4", "r1": "0.1", "r2": "0.5", "crc": "1", "dir": "1", "g": "0", "peck": "0.2", "feed": "12", "fp": "6", "fin": "0.005"},
            ),
        ),
    ),
    "std_bolt_circle": _BuiltinCycleSpec(
        cycle_id="std_bolt_circle",
        category="Holes, Chamfers & Undercuts",
        title="Bolt Circle Pattern (Event 5)",
        badge="5",
        event_id="5",
        g_code=None,
        description="Authentic ConvoMill Event (5) circular bolt hole pattern with optional arc span & hole peck cycle.",
        default_tool=3,
        default_rpm=2000,
        pre_move_xy=("cx", "cy", "r2"),
        word_map=(
            ("rad", "R"), ("a0", "A"), ("n", "H"), ("cyc", "G"),
            ("z", "Z"), ("r1", "W"), ("r2", "O"), ("peck", "K"), ("feed", "F"),
        ),
        params=(
            _bp("cx", "Center X", "0"),
            _bp("cy", "Center Y", "0"),
            _bp("rad", "Bolt Circle Rad", "1.5"),
            _bp("a0", "Start Angle A", "0", "deg"),
            _bp("n", "Holes (N)", "6", "int"),
            _bp("cyc", "Hole Cycle G", "3", "choice", (("3", "3 - Peck"), ("1", "1 - Drill"), ("2", "2 - Dwell"))),
            _bp("z", "Depth Z", "-0.4", "z"),
            _bp("r1", "Ref Plane W", "0.1", "z"),
            _bp("r2", "Clearance O", "0.5", "z"),
            _bp("peck", "Peck Depth", "0.1"),
            _bp("feed", "Drill Feed", "9", "feed"),
        ),
        presets=(
            _BuiltinCyclePreset(
                "6-Hole 3.0in Flange PCD", 3, 2000,
                {"cx": "0", "cy": "0", "rad": "1.5", "a0": "0", "n": "6", "cyc": "3", "z": "-0.4", "r1": "0.1", "r2": "0.5", "peck": "0.1", "feed": "9"},
            ),
            _BuiltinCyclePreset(
                "8-Hole 4.0in Rotary PCD", 3, 2000,
                {"cx": "0", "cy": "0", "rad": "2.0", "a0": "22.5", "n": "8", "cyc": "1", "z": "-0.35", "r1": "0.1", "r2": "0.5", "peck": "0", "feed": "10"},
            ),
        ),
    ),
}

_CYCLE_CATALOG_ORDER: tuple[int | str, ...] = (
    1, 2, 3, 4, "c_cavity_swept",
    5, 6, 7, 8, 9,
    10, 11, 12, "std_frame_pocket", "std_circle_helix",
    13, 14, 19,
    15, 16, "std_bolt_circle", 17, 18,
)


def _ext_to_builtin_spec(c: Any) -> _BuiltinCycleSpec:
    return _BuiltinCycleSpec(
        cycle_id=c.cycle_id,
        category=c.studio_category,
        title=c.studio_title,
        badge=f"X G{c.g}",
        event_id="X",
        g_code=c.g,
        description=c.summary,
        default_tool=c.default_tool,
        default_rpm=c.default_rpm,
        word_map=tuple((f.studio_key, f.letter) for f in c.fields),
        params=tuple(
            _BuiltinParamSpec(
                key=f.studio_key,
                label=f.label,
                default=f.blank_default_str,
                kind=f.studio_kind,
                choices=f.choices,
                hint=f.hint_note,
            )
            for f in c.fields
        ),
        presets=tuple(
            _BuiltinCyclePreset(ps.name, ps.tool_num, ps.rpm, dict(ps.values))
            for ps in c.presets
        ),
    )


def _get_builtin_cycle_catalog() -> tuple[_BuiltinCycleSpec, ...]:
    from dp_to_gcode.ext_cycles import EXT_CYCLE_BY_G

    items: list[_BuiltinCycleSpec] = []
    for entry in _CYCLE_CATALOG_ORDER:
        if isinstance(entry, int):
            spec = EXT_CYCLE_BY_G.get(entry)
            if spec is not None:
                items.append(_ext_to_builtin_spec(spec))
        elif entry in _CLASSIC_CYCLE_BY_ID:
            items.append(_CLASSIC_CYCLE_BY_ID[entry])
    return tuple(items)


def _build_builtin_cycle_blocks(
    spec: _BuiltinCycleSpec,
    values: dict[str, str],
) -> list[tuple[str, dict[str, str]]]:
    blocks: list[tuple[str, dict[str, str]]] = []
    if spec.pre_move_xy is not None:
        xk, yk, zk = spec.pre_move_xy
        pre_fields = {
            "X": (values.get(xk) or "0").strip() or "0",
            "Y": (values.get(yk) or "0").strip() or "0",
        }
        zval = (values.get(zk) or "").strip()
        if zval:
            pre_fields["Z"] = zval
        blocks.append(("0", pre_fields))

    main_fields: dict[str, str] = {}
    if spec.g_code is not None:
        main_fields["G"] = str(spec.g_code)
    for key, letter in spec.word_map:
        raw = (values.get(key) or "").strip()
        if raw != "":
            main_fields[letter] = raw
    blocks.append((spec.event_id, main_fields))
    return blocks


def _format_dp_block_line(seq: int, event_id: str, fields: dict[str, str]) -> str:
    body = "".join(f"{k}{v}" for k, v in fields.items())
    return f"N{seq}({event_id}){body}$"


def _format_extended_cycles_summary() -> str:
    """Build live summary of built-in Event (X) Extended Cycles from dp_to_gcode.ext_cycles."""
    try:
        from dp_to_gcode.ext_cycles import CYCLE_GROUPS, EXT_CYCLES

        ext = sorted(EXT_CYCLES, key=lambda c: int(c.g))
        if ext:
            max_g = max(int(c.g) for c in ext)
            items = ", ".join(f"G{c.g} {c.studio_title}" for c in ext)
            groups = ", ".join(CYCLE_GROUPS)
            return f"G1..G{max_g} ({groups}): {items}"
    except Exception:
        pass
    return (
        "G1..G19: G1 oval ball bowl, G2 stadium half-round ball trough, G3 dish/dome, "
        "G4 cone bore, G5 slot, G6 trochoid slot, G7 ellipse, G8 N-polygon, G9 keyway, "
        "G10 zig-zag face mill, G11 rect boss, G12 circ boss, G13 helix bore, G14 thread mill, "
        "G15 hole line, G16 hole grid, G17 chamfer, G18 T-slot, G19 NPT tapered pipe thread mill"
    )


def lookup_builtin_cycles(query: str = "") -> dict[str, Any]:
    """Search dp_to_gcode.ext_cycles + classic Event (3)/(4)/(5)/(C) specs for word maps & shop presets."""
    try:
        catalog = _get_builtin_cycle_catalog()
    except Exception as exc:
        return {"ok": False, "matches": [], "message": f"Built-in cycles library unavailable: {exc}"}

    raw_q = (query or "").strip()
    q_low = raw_q.lower()
    if not q_low:
        summary = [
            {
                "cycle_id": c.cycle_id,
                "badge": c.badge,
                "event_id": c.event_id,
                "g_code": c.g_code,
                "title": c.title,
                "category": c.category,
                "preset_names": [p.name for p in c.presets],
            }
            for c in catalog
        ]
        return {
            "ok": True,
            "count": len(summary),
            "cycles": summary,
            "message": f"Listed all {len(summary)} built-in conversational & extended cycles (query by keyword like 'NPT' or 'G19' for exact word maps & presets).",
        }

    tokens = [t for t in re.split(r"[\s,]+", q_low) if t]
    scored: list[tuple[int, Any]] = []
    for c in catalog:
        g_tag = f"g{c.g_code}" if c.g_code is not None else ""
        hay = " ".join(
            [
                c.cycle_id,
                c.badge,
                g_tag,
                c.title,
                c.category,
                c.description,
                " ".join(p.name for p in c.presets),
            ]
        ).lower()
        if all(tok in hay for tok in tokens):
            score = 0
            if g_tag and (q_low == g_tag or g_tag in tokens):
                score += 100
            if q_low in c.title.lower() or q_low in c.cycle_id.lower():
                score += 50
            score += sum(10 for tok in tokens if tok in c.title.lower())
            scored.append((score, c))

    scored.sort(key=lambda item: (-item[0], item[1].g_code or 999, item[1].title))
    hits = [c for _, c in scored[:6]]
    if not hits:
        avail = ", ".join(f"{c.badge} {c.title}" for c in catalog)
        return {
            "ok": True,
            "count": 0,
            "cycles": [],
            "message": f"No built-in cycle matched '{raw_q}'. Available: {avail}",
        }

    details: list[dict[str, Any]] = []
    for c in hits:
        param_by_key = {p.key: p for p in c.params}
        words: dict[str, dict[str, Any]] = {}
        if c.g_code is not None:
            words["G"] = {"label": "Extended Cycle Number", "default": str(c.g_code)}
        for pkey, letter in c.word_map:
            ps = param_by_key.get(pkey)
            entry: dict[str, Any] = {
                "param": pkey,
                "label": ps.label if ps else pkey,
                "default": ps.default if ps else "",
            }
            if ps and ps.choices:
                entry["choices"] = [lbl for _, lbl in ps.choices]
            words[letter] = entry

        preset_rows: list[dict[str, Any]] = []
        for pr in c.presets:
            blks = _build_builtin_cycle_blocks(c, pr.values)
            main_eid, main_fields = blks[-1]
            preset_rows.append(
                {
                    "name": pr.name,
                    "tool": f"T{pr.tool_num}",
                    "rpm": pr.rpm,
                    "event_id": main_eid,
                    "fields": main_fields,
                    "example_block": _format_dp_block_line(10, main_eid, main_fields),
                }
            )
        details.append(
            {
                "cycle_id": c.cycle_id,
                "badge": c.badge,
                "event_id": c.event_id,
                "g_code": c.g_code,
                "title": c.title,
                "category": c.category,
                "description": c.description,
                "default_tool": f"T{c.default_tool}",
                "default_rpm": c.default_rpm,
                "words": words,
                "presets": preset_rows,
            }
        )
    names_s = ", ".join(f"{d['badge']} ({d['title']})" for d in details)
    return {
        "ok": True,
        "count": len(details),
        "cycles": details,
        "message": f"Found {len(details)} built-in cycle(s) for '{raw_q}': {names_s}",
    }


def tool_lines(tools: list[dict[str, Any]]) -> list[str]:
    """The tool table for the assistant: a line a tool, or, when it is a long one, a line a kind with all its sizes."""
    def note(t):
        text = str(t.get("comment") or "").split(", sim tool")[0].strip()
        return "" if text.startswith("sim tool") else text
    if len(tools) <= 60:
        return [f"T{t['tool']}: D={t.get('diameter', 0):.4f}\"" + (f" {note(t)[:40]}" if note(t) else "") for t in tools]
    from tool_profile import parse_tool_profile, tool_use
    names = {"mill": "end mills", "drill": "drills", "tap": "taps", "chamfer": "chamfer mills and countersinks", "spot": "spot and center drills", "engrave": "engraving tools", "threadmill": "thread mills"}
    kinds: dict[str, list[str]] = {}
    for t in tools:
        text = re.sub(r"^\[[^\]]*\]\s*", "", note(t))
        shape = parse_tool_profile(str(t.get("comment") or ""), float(t.get("diameter") or 0))["shape"]
        kind = "ball end mills" if shape == "ball" else names.get(tool_use(str(t.get("comment") or ""), shape), "others")
        # its size alone says enough, for the ones there are many of
        short = re.sub(r"\s*(?:ball end mill|end mill|drill|tap)\b.*$", "", text) if kind in ("end mills", "ball end mills", "drills", "taps") else text
        kinds.setdefault(kind, []).append(f"T{t['tool']} {short[:40] or format(t.get('diameter', 0), '.4f')}")
    return [f"{kind}: {'; '.join(rows)}." for kind, rows in kinds.items()]


def build_system_instruction(ctx: dict[str, Any], path_mode: str = "auto", *, dev_mode: bool = False) -> str:
    tools_lines = tool_lines(ctx.get("tools") or [])
    prog = ctx.get("program") or {}
    blocks = prog.get("blocks") or []
    block_lines = [str(b.get("line", "")) for b in blocks[:24]]
    cad_ctx = ctx.get("cad") if isinstance(ctx.get("cad"), dict) else None
    cad_line = ""
    if cad_ctx:
        stk = cad_ctx.get("stock") if isinstance(cad_ctx.get("stock"), dict) else {}
        stk_str = f"{stk.get('x')}x{stk.get('y')}x{stk.get('z')}" if stk else "unknown"
        mat_s = str(cad_ctx.get("material") or "unknown").upper()
        cad_line = (
            f"\nActive CAD Sidecar: {cad_ctx.get('name', 'CAD')} "
            f"({mat_s}, stock {stk_str} {cad_ctx.get('units', 'inch')}, "
            f"{cad_ctx.get('origin', 'corner')} origin)"
        )
        if cad_ctx.get("python"):
            cad_line += f"\nIts part as Python (to change it, give model_part the whole of it anew, without the units, setup and import lines):\n{cad_ctx['python']}"
        cad_line += plan_change.words(ctx.get("plan"))
    event_summary = "; ".join(
        f"({s.event_id}) {s.screen_title}: words {','.join(f.letter for f in s.fields)}"
        for s in AUTHENTIC_EVENTS
    )
    mode_hint = {
        "dictate": "User selected DICTATE mode: prefer Path 1 conversational block tools.",
        "cad_cam": "User selected CAD->CAM mode: prefer Path 2 generate_cad_and_cam_part or write_dp_program.",
    }.get(path_mode, "Route automatically between Path 1 (single block dictation), Path 2 (CAD+CAM), and write_dp_program.")
    dev_hint = (
        "\nDEV MODE ENABLED: You have full repository Dev Agent tools (`dev_list_files`, `dev_search_code`, "
        "`dev_read_file`, `dev_edit_file`, `dev_multi_edit`, `dev_git_status_diff`, `dev_read_chat_log`, "
        "`dev_run_tests`, `dev_reload_gui`, `dev_revert_last_edit`). "
        "Always read relevant lines before editing, batch multiple edits to one file with `dev_multi_edit`, "
        "verify changes with `dev_run_tests` when appropriate, and call `dev_reload_gui` only after clean Python edits.\n\n"
        + DEV_AGENT_CONTEXT
        if dev_mode
        else ""
    )

    return (
        "You are the shop-floor voice programmer for an classic control CNC mill running LinuxCNC.\n"
        f"{mode_hint}{dev_hint}\n"
        "Conventions:\n"
        "- Multi-turn context is active: honor specifications stated in earlier turns without re-asking for values already given.\n"
        "- When generating a new program (`generate_cad_and_cam_part` or `write_dp_program`), it is automatically saved to Catalog, opened in the CRT, and loaded to CNC when IDLE. "
        "A part made of holes, pockets, slots, grooves, steps, pads, a faced top and engraved text (a part or serial number, a label) goes straight into `generate_cad_and_cam_part`: no cycle or catalog lookup first, and no `write_dp_program`.\n"
        "- What that list can't say (rounded or chamfered edges, floor fillets, domes, slopes, tapers, curved outlines, tapped holes, pads side by side, work on the underside or in a side), or a change to a part whose Python is shown below, goes into `model_part`. "
        "Curved faces need a ball end mill no bigger than the hollow ([BALL] in the tool table), a tapped hole its tap or a thread mill: when none is there, say so and ask before you make it. "
        "Missing sizes are asked for there too. Its result says that the page is building it: the reply then says what is being made, not that it is done.\n"
        "- How the loaded part is cut goes into `change_plan`, once 'How it is cut now' is shown below: another tool for a cut, a cut left out, no spotting, clamps or the vise, only from the top, three of them. "
        "The part itself is not made again for that. When it says that something can't be done, tell the operator why in its words, and don't try it in another way.\n"
        "- The shop's facing defaults: use G7 pockets in Event (3) Frame Mill for rectangular facing (`face_mill` with shape='rect') and G7 pockets in Event (4) Circle Mill for round/cylindrical facing (`face_mill` with shape='circle'/diameter/radius or `face_circle`); for odd/irregular shapes use Event (1) Linear Mill point-to-point (via `write_dp_program` or Path 1).\n"
        "- Use `write_dp_program` whenever custom conversational code is clearer/more exact than presets, and prefer explicit words on Event (3)/(4) per shop convention.\n"
        "- Use `open_catalog_program` to open any saved program from the Catalog into the CRT/CNC, and `run_graphics_dry_run` to run a safe software-only GRAPHICS dry-run animation.\n"
        "- Block numbers use standard sequential integers N1, N2, N3... (or .5 midpoint inserts).\n"
        "- Single T-code mode is active: use `T<n>` alone on (9) M Function lines (it sets both H and D). A tool over T99 is written twice there: T355 as T355355.\n"
        "- Circle Mill (4) requires R and Z; Frame Mill (3) requires X (width), Y (height), Z; Bolt Circle (5) requires R, H (holes), Z.\n"
        "- Cycle-First Priority (STRICT): ALWAYS prefer built-in ConvoMill conversational events (0)-(5)/(C), built-in Extended Cycles Event (X), and existing built-in/Catalog programs (`list_catalog_programs` / `open_catalog_program`) BEFORE falling back to raw (E) EIA G-code (such as hand-coded G2/G3 helices or manual loops). For single blocks and for what a part made with `generate_cad_and_cam_part` can't have (NPT tapered pipe threads, thread milling, bowls, cones, keyways, chamfers, T-slots), call `lookup_builtin_cycles` first to retrieve exact Event (X) word letters and shop presets.\n"
        "- Missing-Cycle Prompt: If an operator requests a machining operation NOT covered by any built-in conversational event or Extended Cycle (X), briefly ask whether they want you to build a new reusable Extended Cycle for it (or write custom conversational/EIA code right now) instead of silently emitting raw (E) EIA G-code.\n"
        f"- Extended Cycles Event (X) supports {_format_extended_cycles_summary()} (also available in the QUICK -> CYCLES studio; use `lookup_builtin_cycles` for exact words & presets).\n"
        "- In (3) or (4), L0.002/ means walls-only finish (slash suffix), L0.002 means walls+floor.\n"
        "- Past chat archive: use `search_past_sessions` and `read_past_session` whenever the operator asks about earlier parts, threads, setups, or previous conversations across sessions.\n"
        "- NEVER attempt to start physical spindle motion, Cycle Start, servo enable, or homing — only edit/stage programs, CAD previews, and software-only GRAPHICS dry runs.\n"
        "- When user input is audio, pass the exact verbatim words spoken in tool arg 'spoken_transcript' (or start a pure text reply with 'Heard: \"...\"').\n"
        "- Keep spoken replies concise (1-2 sentences) confirming exact N# blocks or asking for missing required values.\n"
        f"Events: {event_summary}\n"
        f"Active Tool Table: {', '.join(tools_lines) or 'default T1..T20'}{cad_line}\n"
        f"Current Program ({prog.get('prog_name', 'P0000001')}, mode={prog.get('mode', 'START')}, idx={prog.get('prog_idx', 0)}):\n"
        + ("\n".join(block_lines) if block_lines else "(empty)")
    )


def execute_tool_call(
    name: str,
    args: dict[str, Any] | None,
    proxy: _BridgeProxy,
    *,
    auto_load_cad: bool = True,
    on_progress: Callable[[dict[str, Any]], None] | None = None,
    dev_mode: bool = False,
    dev_session: DevAgentSession | None = None,
    on_reload_gui: Callable[[], None] | None = None,
) -> dict[str, Any]:
    """Execute a Gemini tool call safely against ConvoMill core, CAM bridge, or guarded Dev Agent."""
    if name in DEV_TOOL_NAMES:
        if not dev_mode or dev_session is None:
            return {"ok": False, "message": "DEV Mode is OFF — enable the DEV pill in VOICE / AI to edit repository code."}
        return execute_dev_tool_call(name, args, dev_session, on_reload_gui=on_reload_gui)

    a = dict(args or {})
    a.pop("spoken_transcript", None)
    if name == "insert_conversational_block":
        return proxy.program_edit({
            "action": "insert",
            "event_id": str(a.get("event_id", "0")),
            "fields": dict(a.get("fields") or {}),
            "after_seq": a.get("after_seq"),
            "focus_crt": True,
            "auto_load": True,
            "source": "voice",
        })
    if name == "edit_conversational_block":
        return proxy.program_edit({
            "action": "edit",
            "target_seq": a.get("target_seq"),
            "fields": dict(a.get("fields") or {}),
            "focus_crt": True,
            "auto_load": True,
            "source": "voice",
        })
    if name == "delete_conversational_block":
        return proxy.program_edit({
            "action": "delete",
            "target_seq": a.get("target_seq"),
            "focus_crt": True,
            "auto_load": True,
            "source": "voice",
        })
    if name == "undo_last_edit":
        return proxy.program_undo()
    if name == "renumber_program":
        return proxy.program_edit({
            "action": "renumber",
            "focus_crt": False,
            "auto_load": True,
            "source": "voice",
        })
    if name == "switch_crt_screen":
        return proxy.program_edit({
            "action": "set_mode",
            "crt_mode": str(a.get("mode", "PROGRAM")),
            "source": "voice",
        })
    if name == "model_part":
        model, wrong = part_python.hold(a)
        if model is None:
            return {"ok": False, "message": wrong}
        model["request"] = getattr(proxy, "request", None)
        proxy.model = model
        return {"ok": True, "message": f"Building {model['name']} in the page; it makes the program and sends back what goes wrong"}
    if name == "change_plan":
        return plan_change.change(a, proxy)
    if name == "generate_cad_and_cam_part":
        from console_core import program_mark
        spec = a.get("part_spec") if isinstance(a.get("part_spec"), dict) else a
        ctx = proxy.get_context()
        if callable(on_progress):
            feats = spec.get("features") if isinstance(spec, dict) else []
            feat_cnt = len(feats) if isinstance(feats, list) else 0
            try:
                on_progress({
                    "kind": "sys",
                    "message": f"Compiling Build123D CAD + CAM ({feat_cnt} feature{'s' if feat_cnt != 1 else ''})...",
                })
            except Exception:
                pass
        try:
            cam_res = compile_spec_to_dp(
                spec,
                ctx.get("tools"),
                custom_script=a.get("script") if isinstance(a.get("script"), str) else None,
                max_rpm=proxy.max_rpm(),
                spindle=proxy.spindle(),
            )
            cam_res = proxy.own_name(spec, cam_res, ctx.get("tools"))
        except Exception as exc:
            return {"ok": False, "message": f"CAD/CAM error: {exc}"}

        if callable(on_progress):
            try:
                engine = "Build123D" if cam_res.get("build123d_executed") else "wireframe"
                on_progress({
                    "kind": "sys",
                    "message": f"CAD ({engine}, {len(cam_res.get('edges') or ())} edges) -> staging {cam_res['prog_name']}.DP...",
                })
            except Exception:
                pass

        # Push Build123D wireframe + stock/material to 3D viewport and save sidecar
        cad_payload = {
            "name": cam_res["prog_name"],
            "full_name": cam_res["full_name"],
            "material": cam_res.get("material") or "",
            "units": cam_res["units"],
            "origin": cam_res.get("origin") or "corner",
            "stock": cam_res.get("stock"),
            "stock_bbox": cam_res["stock_bbox"],
            "edges": cam_res["edges"],
            "part_spec": cam_res.get("part_spec"),
            "script": cam_res["script"],
            "step_path": cam_res["step_path"],
            "stl_path": cam_res["stl_path"],
            "build123d_executed": cam_res["build123d_executed"],
            "made_text": program_mark(cam_res["dp_text"]),
        }
        proxy.set_cad_preview(cad_payload)

        want_load = bool(a.get("auto_load", auto_load_cad))
        before = proxy.catalog_files(cam_res["prog_name"])
        cat_path = proxy.save_to_catalog(f"{cam_res['prog_name']}.dp", cam_res["dp_text"])
        sidecar_path = save_cad_sidecar(cat_path, cad_payload, another_part=True) if cat_path is not None else None
        if cat_path is not None:
            note_request(cat_path, getattr(proxy, "request", None))
        up = proxy.upload_cam(
            name=f"{cam_res['prog_name']}.DP",
            text=cam_res["dp_text"],
            source="voice-cad",
            auto_load=want_load,
            units=cam_res["units"],
        )
        # Immediately open newly created part in CRT PROGRAM mode (+ load to CNC when auto_load/IDLE)
        auto_open = bool(a.get("auto_open", True))
        opened_crt = False
        if cam_res["ok"] and auto_open:
            ed_res = proxy.open_dp_in_crt(cam_res["prog_name"], cam_res["dp_text"], load_to_cnc=want_load)
            opened_crt = bool(ed_res.get("ok"))
            if opened_crt and proxy.core is not None:
                proxy.core.undo_restores(before)            # Undo brings the block and the model back too

        job_id = (up.get("job") or {}).get("job_id", "STAGED")
        dest_tags = [job_id]
        if cat_path is not None:
            dest_tags.append(f"Catalog:{cat_path.name}")
        if opened_crt:
            dest_tags.append("CRT")
        msg = (
            f"Built {cam_res['prog_name']} ({cam_res['block_count']} blocks, "
            f"tools T{',T'.join(str(t) for t in cam_res['tools_used'])}) -> {', '.join(dest_tags)}"
        )
        if cam_res["warnings"]:
            msg += f" | Warn: {'; '.join(cam_res['warnings'][:5])}"
        return {
            "ok": bool(up.get("ok")) and bool(cam_res["ok"]),
            "message": msg,
            "job_id": job_id,
            "job": up.get("job"),
            "catalog_path": str(cat_path) if cat_path else None,
            "cad_sidecar_path": str(sidecar_path) if sidecar_path else None,
            "opened_in_crt": opened_crt,
            "dp_text": cam_res["dp_text"],
            "script": cam_res["script"],
            "script_path": cam_res["script_path"],
            "edge_count": len(cam_res["edges"]),
            "build123d_executed": cam_res["build123d_executed"],
            "warnings": cam_res["warnings"],
        }
    if name == "write_dp_program":
        from dp_model import validate_dp_program

        pname = re.sub(r"[^A-Z0-9_-]", "", str(a.get("prog_name") or "CUSTOM").upper())[:16] or "CUSTOM"
        dp_text = str(a.get("dp_text") or "").strip()
        if not dp_text:
            return {"ok": False, "message": "write_dp_program requires non-empty dp_text."}
        if not dp_text.startswith("("):
            dp_text = f"({pname})\n{dp_text}"
        if not dp_text.splitlines()[-1].strip().upper().startswith("END"):
            dp_text = f"{dp_text}\nEND"
        said = str(a.get("units") or "").strip().lower()
        units = "mm" if said.startswith(("m", "si")) else "inch"
        vres = validate_dp_program(dp_text, units="inch", name=f"{pname}.DP")
        if vres.ok:
            # the units the control is in at the first move, whatever the program says elsewhere
            now = "inch"
            for ln in re.sub(r"\([^)]*\)", "", str(vres.gcode or "")).splitlines():
                m = re.search(r"\bG(20|21)\b", ln)
                now = ("mm" if m.group(1) == "21" else "inch") if m else now
                if re.search(r"\bo<dp_|\b[XYZ]\s*[-+.\d\[]", ln, re.I):
                    break
            if units == "mm" and now != "mm":
                return {"ok": False, "message": "An mm program must switch to metric before its first move, or the control reads its sizes as inches: make N1 (S)P1$ and number on."}
            if said and units == "inch" and now == "mm":
                return {"ok": False, "message": "The program switches to metric with (S)P1, but its units are given as inch: say which it is."}
            units = now
        if not vres.ok:
            errs = "; ".join(str(e) for e in getattr(vres, "errors", [])[:4])
            return {"ok": False, "message": f"DP validation error: {errs or 'invalid program'}"}
        proxy.set_cad_preview(None)
        want_load = bool(a.get("auto_load", True))
        cat_path = proxy.save_to_catalog(f"{pname}.dp", dp_text)
        if cat_path is not None:
            note_request(cat_path, getattr(proxy, "request", None))
        up = proxy.upload_cam(
            name=f"{pname}.DP",
            text=dp_text,
            source="voice-dp",
            auto_load=want_load,
            units=units,
        )
        opened_crt = False
        if bool(a.get("auto_open", True)):
            ed_res = proxy.open_dp_in_crt(pname, dp_text, load_to_cnc=want_load)
            opened_crt = bool(ed_res.get("ok"))
        job_id = (up.get("job") or {}).get("job_id", "STAGED")
        tags = [job_id]
        if cat_path is not None:
            tags.append(f"Catalog:{cat_path.name}")
        if opened_crt:
            tags.append("CRT")
        warns = [str(w) for w in getattr(vres, "warnings", [])]
        msg = f"Program {pname}.dp validated & opened -> {', '.join(tags)}"
        if warns:
            msg += f" | Warn: {warns[0]}"
        return {
            "ok": True,
            "message": msg,
            "job_id": job_id,
            "catalog_path": str(cat_path) if cat_path else None,
            "opened_in_crt": opened_crt,
            "dp_text": dp_text,
            "warnings": warns,
        }
    if name == "lookup_builtin_cycles":
        return lookup_builtin_cycles(str(a.get("query") or ""))
    if name == "list_catalog_programs":
        return proxy.list_catalog(str(a.get("query") or ""))
    if name == "open_catalog_program":
        return proxy.open_catalog_program(
            str(a.get("name") or ""),
            load_to_cnc=bool(a.get("load_to_cnc", True)),
        )
    if name == "run_graphics_dry_run":
        return proxy.run_graphics_dry_run(
            view=str(a.get("view") or "ISO"),
            single_block=bool(a.get("single_block", False)),
        )
    if name == "search_past_sessions":
        q = str(a.get("query") or "").strip()
        lim = max(1, min(25, int(a.get("limit") or 8)))
        hits = ChatSessionStore().search_sessions(q, limit=lim)
        return {
            "ok": True,
            "query": q,
            "matches": hits,
            "message": f"Found {len(hits)} match(es) across archived sessions for '{q}'." if hits else f"No archived session matches for '{q}'.",
        }
    if name == "read_past_session":
        sid = str(a.get("session_id") or "").strip()
        max_t = max(1, min(30, int(a.get("max_turns") or 12)))
        store = ChatSessionStore()
        meta = store.get_session_meta(sid)
        if not meta:
            return {"ok": False, "message": f"Session '{sid}' not found."}
        recs = [r for r in store.read_session_records(sid, full=False) if r.get("type") in ("turn", "live_turn", "compaction")]
        tail = recs[-max_t:]
        summary_lines = []
        for r in tail:
            if r.get("type") == "compaction":
                summary_lines.append(f"[COMPACTION] {r.get('summary', '')}")
            else:
                summary_lines.append(f"Turn {r.get('turn_index')}: YOU={r.get('user_text', '')} -> AI={r.get('reply') or r.get('error', '')}")
        return {
            "ok": True,
            "session": meta,
            "content": "\n".join(summary_lines) or "(empty session)",
            "message": f"Loaded {len(tail)} record(s) from session '{meta.get('title', sid)}'.",
        }
    if name == "answer_operator_question":
        return {"ok": True, "message": str(a.get("answer", ""))}
    return {"ok": False, "message": f"Unknown tool '{name}'"}


# ---------------------------------------------------------------------------
# Deterministic Local Offline Evaluator Parser (Path 1 & Path 2 without key)
# ---------------------------------------------------------------------------
def _extract_after(pattern: str, text: str) -> float | None:
    m = re.search(pattern, text, re.I)
    if not m:
        return None
    try:
        return float(m.group(1))
    except (TypeError, ValueError):
        return None


def _extract_dim_or_frac(pattern: str, text: str) -> float | None:
    m = re.search(pattern, text, re.I)
    if not m:
        return None
    raw_v = m.group(1).strip()
    fm = re.fullmatch(r"(\d+)\s*/\s*(\d+)", raw_v)
    if fm:
        den = int(fm.group(2))
        return float(fm.group(1)) / den if den else None
    try:
        return float(raw_v)
    except (TypeError, ValueError):
        return None


def _fmt_local_val(v: float) -> str:
    s = f"{v:.5f}".rstrip("0").rstrip(".")
    return "0" if s in ("", "-0") else s


def _classify_spoken_ext_g(norm_txt: str) -> int | str | None:
    if any(w in norm_txt for w in ("npt", "pipe thread", "tapered thread", "taper thread")):
        return 19
    if any(w in norm_txt for w in ("thread mill", "helical thread", "internal thread", "external thread", "straight thread", "thread")):
        return 14
    if any(w in norm_txt for w in ("t-slot", "t slot", "tslot", "undercut")):
        return 18
    if any(w in norm_txt for w in ("trochoid", "trochoidal", "hsm slot")):
        return 6
    if any(w in norm_txt for w in ("keyway", "key seat", "keyseat")):
        return 9
    if any(w in norm_txt for w in ("stadium", "half-round", "half round", "ball trough", "finger pull", "capsule", "d-pocket", "d pocket")):
        return 2
    if any(w in norm_txt for w in ("rounded slot", "straight slot", "arc slot", "obround", "slot")):
        return 5
    if any(w in norm_txt for w in ("dish", "dome", "spherical", "hemisphere")):
        return 3
    if any(w in norm_txt for w in ("cone bore", "conical", "tapered bore", "taper bore", "cone")):
        return 4
    if any(w in norm_txt for w in ("oval bowl", "oval ball bowl", "bowl")):
        return 1
    if any(w in norm_txt for w in ("ellipse", "elliptical", "oval pocket")):
        return 7
    if any(w in norm_txt for w in ("polygon", "hex pocket", "hexagonal", "hexagon", "hex", "octagon", "octagonal", "pentagon", "triangle")):
        return 8
    if any(w in norm_txt for w in ("face mill", "zig-zag", "zigzag", "skim pass", "facing")):
        return 10
    if any(w in norm_txt for w in ("rect boss", "rectangular boss", "square boss")) or (
        "boss" in norm_txt and (re.search(r"(\d+(?:\.\d+)?)\s*(?:by|x|×)\s*(\d+(?:\.\d+)?)", norm_txt) or "corner" in norm_txt)
    ):
        return 11
    if any(w in norm_txt for w in ("circ boss", "circular boss", "round boss", "boss")):
        return 12
    if any(w in norm_txt for w in ("helix bore", "helical bore", "interpolated bore", "bore")):
        return 13
    if any(w in norm_txt for w in ("hole grid", "hole matrix", "serpentine", "grid of holes")):
        return 16
    if any(w in norm_txt for w in ("hole line", "linear hole", "row of holes", "angled hole")):
        return 15
    if any(w in norm_txt for w in ("chamfer", "countersink", "deburr", "edge break", "bevel")):
        return 17
    if any(w in norm_txt for w in ("cavity", "swept trough", "convex ridge")):
        return "C"
    return None


def _parse_explicit_ext_cycle(norm_txt: str, raw: str) -> tuple[int | None, str]:
    patterns = (
        r"\(\s*x\s*(?:g\s*)?(1\d|[1-9])\s*\)\s*(.*)$",
        r"\(\s*x\s*\)\s*g\s*(1\d|[1-9])\b\s*(.*)$",
        r"\bx\s+g\s*(1\d|[1-9])\b\s*(.*)$",
        r"\bextended\s+(?:cycle\s+)?(?:g\s*)?(1\d|[1-9])\b\s*(.*)$",
    )
    for pat in patterns:
        m = re.search(pat, raw, re.I)
        if m:
            g = int(m.group(1))
            if 1 <= g <= 19:
                return g, (m.group(2) or "")
    if not any(w in norm_txt for w in ("position", "rapid", "linear", "line move", "frame", "circle", "bolt")):
        m = re.search(
            r"\bx(1\d|[1-9])\b(?=\s+(?:x\s*[+-]?[\d.]|y\s*[+-]?[\d.]|z\s*[+-]?[\d.]|l\s*[\d.]|h\s*[\d.]|w\s*[\d.]|i\s*[+-]?[\d.]|j\s*[+-]?[\d.]|k\s*[\d.]|t\s*[+-]?[\d.]|r\s*[+-]?[\d.]|bowl|dish|dome|cone|slot|ellipse|polygon|hex|keyway|face|boss|bore|thread|hole|chamfer|t-slot|npt))",
            raw,
            re.I,
        )
        if m:
            g = int(m.group(1))
            if 1 <= g <= 19:
                return g, raw[m.end():]
    return None, ""


def _parse_local_extended_cycle_or_c(
    norm_txt: str,
    raw: str,
    dir_choice: Callable[[str], str],
) -> list[tuple[str, dict[str, Any]]] | None:
    explicit_g, explicit_tail = _parse_explicit_ext_cycle(norm_txt, raw)
    target: int | str | None = explicit_g if explicit_g is not None else _classify_spoken_ext_g(norm_txt)
    if target is None:
        return None

    if target == "C":
        fields_c: dict[str, str] = {
            "G": "9" if ("convex" in norm_txt or "ridge" in norm_txt) else "8",
            "R": _fmt_local_val(_extract_after(r"(?:start\s*radius|r)\s*(\d+(?:\.\d+)?)", norm_txt) or 0.6),
            "D": _fmt_local_val(_extract_after(r"(?:end\s*radius|d)\s*(\d+(?:\.\d+)?)", norm_txt) or 0.4),
            "L": _fmt_local_val(_extract_after(r"(?:length|l)\s*(\d+(?:\.\d+)?)", norm_txt) or 2.0),
            "I": _fmt_local_val(_extract_after(r"(?:inc|step|i)\s*(\d+(?:\.\d+)?)", norm_txt) or 0.2),
            "F": _fmt_local_val(_extract_after(r"(?:feed|f)\s*(\d+(?:\.\d+)?)", norm_txt) or 20.0),
        }
        return [("insert_conversational_block", {"event_id": "C", "fields": fields_c})]

    from dp_to_gcode.ext_cycles import EXT_CYCLE_BY_G

    g = int(target)
    spec = EXT_CYCLE_BY_G[g]
    valid_letters = {f.letter for f in spec.fields}
    by_letter = {f.letter: f for f in spec.fields}
    fields: dict[str, str] = {"G": str(g)}

    # Seed nominal NPT preset if matched on G19 before applying spoken overrides
    preset_seeded: set[str] = set()
    if g == 19:
        npt_tokens = (
            ("1/8", "1/8-27"), ("1/4", "1/4-18"), ("3/8", "3/8-18"),
            ("1/2", "1/2-14"), ("half inch", "1/2-14"),
            ("3/4", "3/4-14"), ("1-11.5", "1-11.5"), ("1 inch", "1-11.5"), ("1\"", "1-11.5"),
        )
        for tok, pname_part in npt_tokens:
            if tok in norm_txt:
                want_ext = any(w in norm_txt for w in ("external", "male", "od"))
                picked = None
                for ps in spec.presets:
                    if pname_part in ps.name and (not want_ext or "External" in ps.name):
                        picked = ps
                        break
                if picked is None:
                    for ps in spec.presets:
                        if pname_part in ps.name:
                            picked = ps
                            break
                if picked is not None:
                    for fl in spec.fields:
                        val = picked.values.get(fl.studio_key)
                        if val:
                            fields[fl.letter] = str(val)
                            preset_seeded.add(fl.letter)
                    break

    # Extract explicit uppercase/lowercase single-letter words from dictated block tail
    explicit_words: set[str] = set()
    if explicit_tail:
        for ltr, val in re.findall(r"\b([A-Z])\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)/?)", explicit_tail.upper()):
            if ltr in valid_letters and ltr != "G":
                fields[ltr] = val
                explicit_words.add(ltr)

    def _can_set(ltr: str) -> bool:
        return ltr in valid_letters and ltr not in explicit_words and (ltr not in fields or ltr in preset_seeded)

    if explicit_g is None or not explicit_words:
        # Extract coordinates & common natural-language parameters
        for ax in ("x", "y"):
            av = _extract_after(rf"\b{ax}\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))", norm_txt)
            if av is not None and _can_set(ax.upper()):
                fields[ax.upper()] = _fmt_local_val(av)

        z_explicit = _extract_after(r"\bz\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))", norm_txt)
        z_depth = _extract_after(r"(?:depth|deep)\s*(?:of\s*|to\s*)?([+-]?(?:\d+(?:\.\d+)?|\.\d+))", norm_txt)
        if z_explicit is not None and _can_set("Z"):
            fields["Z"] = _fmt_local_val(z_explicit)
        elif z_depth is not None and _can_set("Z"):
            def_z = by_letter["Z"].default if "Z" in by_letter else -0.25
            val_z = -abs(z_depth) if (isinstance(def_z, (int, float)) and def_z < 0) else z_depth
            fields["Z"] = _fmt_local_val(val_z)

        dims = re.search(r"(?<![a-z])(\d+(?:\.\d+)?|\.\d+)\s*(?:by|x|×)\s*(\d+(?:\.\d+)?|\.\d+)", norm_txt)
        if dims:
            d1, d2 = float(dims.group(1)), float(dims.group(2))
            if g == 16 and "N" not in fields and "H" not in fields:
                fields["N"] = str(max(1, int(round(d1))))
                fields["H"] = str(max(1, int(round(d2))))
            elif g in (1, 2, 5, 6, 7, 9, 10, 11):
                if "L" not in fields:
                    fields["L"] = _fmt_local_val(d1)
                if "H" not in fields:
                    fields["H"] = _fmt_local_val(d2)

        len_v = _extract_dim_or_frac(r"(?:length|len)\s*(?:of\s*)?(\d+\s*/\s*\d+|[+-]?(?:\d+(?:\.\d+)?|\.\d+))", norm_txt)
        wid_v = _extract_dim_or_frac(r"(?:width|wide)\s*(?:of\s*)?(\d+\s*/\s*\d+|[+-]?(?:\d+(?:\.\d+)?|\.\d+))", norm_txt)
        dia_v = _extract_dim_or_frac(r"(?:diameter|dia|flats)\s*(?:of\s*)?(\d+\s*/\s*\d+|[+-]?(?:\d+(?:\.\d+)?|\.\d+))", norm_txt)
        rad_v = _extract_dim_or_frac(r"(?<!corner\s)(?:radius|rad)\s*(?:of\s*)?(\d+\s*/\s*\d+|[+-]?(?:\d+(?:\.\d+)?|\.\d+))", norm_txt)
        if dia_v is None and rad_v is not None and g in (3, 12, 13, 14, 17):
            dia_v = 2.0 * rad_v
        if dia_v is None and g == 14:
            tm = re.search(r"(\d+\s*/\s*\d+|\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)", norm_txt)
            if tm:
                dia_v = _extract_dim_or_frac(r"(\d+\s*/\s*\d+|\d+(?:\.\d+)?)", tm.group(1))
                tpi_n = float(tm.group(2))
                if tpi_n > 0 and "K" not in fields:
                    fields["K"] = _fmt_local_val(1.0 / tpi_n)

        if len_v is not None and "L" in valid_letters and "L" not in fields and g != 18:
            fields["L"] = _fmt_local_val(len_v)
        if wid_v is not None:
            if g == 18 and "L" not in fields:
                fields["L"] = _fmt_local_val(wid_v)
            elif g == 17 and "U" not in fields:
                fields["U"] = _fmt_local_val(wid_v)
            elif "H" in valid_letters and "H" not in fields:
                fields["H"] = _fmt_local_val(wid_v)
        if dia_v is not None and "L" in valid_letters and "L" not in fields:
            fields["L"] = _fmt_local_val(dia_v)

        if g == 12:
            sd = _extract_dim_or_frac(r"stock\s*(?:dia(?:meter)?\s*)?(?:of\s*)?(\d+\s*/\s*\d+|\d+(?:\.\d+)?)", norm_txt)
            if sd is not None and "I" not in fields:
                fields["I"] = _fmt_local_val(sd)
        elif g == 11:
            sm = re.search(r"stock\s*(?:of\s*)?(\d+(?:\.\d+)?)\s*(?:by|x|×)\s*(\d+(?:\.\d+)?)", norm_txt)
            if sm:
                if "I" not in fields:
                    fields["I"] = _fmt_local_val(float(sm.group(1)))
                if "J" not in fields:
                    fields["J"] = _fmt_local_val(float(sm.group(2)))

        if g == 4:
            top_d = _extract_dim_or_frac(r"top\s*(?:dia(?:meter)?)?\s*(\d+\s*/\s*\d+|\d+(?:\.\d+)?)", norm_txt)
            bot_d = _extract_dim_or_frac(r"bottom\s*(?:dia(?:meter)?)?\s*(\d+\s*/\s*\d+|\d+(?:\.\d+)?)", norm_txt)
            if top_d is not None and "L" not in fields:
                fields["L"] = _fmt_local_val(top_d)
            if bot_d is not None and "H" not in fields:
                fields["H"] = _fmt_local_val(bot_d)

        if g == 8 and "S" not in fields:
            side_words = {"triangle": 3, "square": 4, "pentagon": 5, "hexagon": 6, "hexagonal": 6, "hex": 6, "heptagon": 7, "octagon": 8, "octagonal": 8}
            sm = re.search(r"(\d+)\s*[-\s]?sid(?:e|ed|es)\b", norm_txt)
            if sm:
                fields["S"] = sm.group(1)
            else:
                for sw, cnt in side_words.items():
                    if re.search(rf"\b{sw}\b", norm_txt):
                        fields["S"] = str(cnt)
                        break

        if g in (14, 19) and "K" not in fields:
            tpi = _extract_after(r"(\d+(?:\.\d+)?)\s*tpi\b", norm_txt)
            pitch = _extract_after(r"pitch\s*(?:of\s*)?(\d+(?:\.\d+)?|\.\d+)", norm_txt)
            if pitch is not None and pitch > 0:
                fields["K"] = _fmt_local_val(pitch)
            elif tpi is not None and tpi > 0:
                fields["K"] = _fmt_local_val(1.0 / tpi)

        if g == 17:
            cw_v = _extract_after(r"(?:chamfer(?:\s*width)?|width)\s*(?:of\s*)?(\d+(?:\.\d+)?|\.\d+)", norm_txt)
            if cw_v is not None and "U" not in fields:
                fields["U"] = _fmt_local_val(cw_v)

        if g == 15 and "N" not in fields:
            nh = _extract_after(r"(\d+)\s*holes?\b", norm_txt)
            if nh is not None:
                fields["N"] = str(max(1, int(nh)))

        if g in (15, 16):
            sp = _extract_after(r"spacing\s*(?:of\s*)?(\d+(?:\.\d+)?|\.\d+)", norm_txt)
            if sp is not None and "I" not in fields:
                fields["I"] = _fmt_local_val(sp)

        scalar_extractors = (
            ("C", r"(?:corner\s*(?:radius|rad))\s*(?:of\s*)?(\d+(?:\.\d+)?|\.\d+)"),
            ("A", r"(?:angle|deg(?:rees?)?)\s*(?:of\s*)?([+-]?(?:\d+(?:\.\d+)?|\.\d+))"),
            ("K", r"(?:stepdown|peck|pitch)\s*(?:of\s*)?(\d+(?:\.\d+)?|\.\d+)"),
            ("P", r"(?:stepover|step\s*over)\s*(?:of\s*)?(\d+(?:\.\d+)?|\.\d+)"),
            ("U", r"(?:finish\s*(?:stock|allow(?:ance)?)?)\s*(?:of\s*)?(\d+(?:\.\d+)?|\.\d+)"),
            ("F", r"(?:feed(?:\s*rate)?)\s*(?:of\s*)?(\d+(?:\.\d+)?)"),
            ("Q", r"(?:plunge(?:\s*feed)?)\s*(?:of\s*)?(\d+(?:\.\d+)?)"),
            ("W", r"(?:clearance|r2)\s*(?:of\s*)?([+-]?(?:\d+(?:\.\d+)?|\.\d+))"),
        )
        for ltr, pat in scalar_extractors:
            if _can_set(ltr):
                v = _extract_after(pat, norm_txt)
                if v is not None:
                    fields[ltr] = _fmt_local_val(v)

        if "M" in valid_letters and _can_set("M"):
            if g == 3 and ("dome" in norm_txt or "convex" in norm_txt):
                fields["M"] = "1"
            elif g in (7, 8) and ("boss" in norm_txt or "outside" in norm_txt):
                fields["M"] = "2"
            elif g in (7, 8) and ("inside" in norm_txt or "contour" in norm_txt):
                fields["M"] = "1"
            elif g in (14, 19) and any(w in norm_txt for w in ("external", "male", "od")):
                fields["M"] = "1"
            elif g == 17 and any(w in norm_txt for w in ("boss", "od", "outside")):
                fields["M"] = "1"

        if "D" in valid_letters and _can_set("D"):
            if g in (14, 19):
                if re.search(r"\b(?:left[\s-]?hand|lh)\b", norm_txt):
                    fields["D"] = "1"
                elif re.search(r"\b(?:right[\s-]?hand|rh)\b", norm_txt):
                    fields["D"] = "0"
            else:
                dc = dir_choice("0")
                if dc != "0":
                    fields["D"] = dc

    # Fill required/useful blank defaults so block validates cleanly
    for fl in spec.fields:
        if fl.letter in fields:
            continue
        if fl.required or (explicit_g is None and fl.letter in ("L", "H", "I", "J", "N", "S", "K", "P", "U", "A", "T", "R", "W", "M", "D") and fl.blank_default_str != ""):
            if fl.blank_default_str != "":
                fields[fl.letter] = fl.blank_default_str
        elif fl.letter == "Z" and fl.blank_default_str != "":
            fields["Z"] = fl.blank_default_str

    return [("insert_conversational_block", {"event_id": "X", "fields": fields})]


_NUM = r"(?<![\w.])(\d+(?:\.\d+)?|\.\d+)(?![\w.]*\d)"
_COUNTS = {w: i for i, w in enumerate("one two three four five six seven eight nine ten eleven twelve".split(), 1)}


def _plain_numbers(text: str) -> str:
    """Fractions, "half an inch" and counts in words as decimal numbers."""
    low = text.lower().replace("×", "x")
    low = re.sub(r"(\d+)[\s-]+(\d+)/(\d+)(?!-?\d)", lambda m: f"{int(m[1]) + int(m[2]) / int(m[3]):g}" if int(m[3]) else m[0], low)
    low = re.sub(r"(?<![\d-])(\d+)/(\d+)(?!-?\d)", lambda m: f"{int(m[1]) / int(m[2]):g}" if int(m[2]) else m[0], low)
    low = re.sub(r"\b(half|quarter)[\s-]+(?:an?\s+)?inch\b", lambda m: "0.5 inch" if m[1] == "half" else "0.25 inch", low)
    return re.sub(r"\b(" + "|".join(_COUNTS) + r")\b(?=[\s\w.]*\bholes\b)", lambda m: str(_COUNTS[m[1]]), low)


def parse_local_voice_command(
    text: str,
    tools: list[dict] | None = None,
    path_mode: str = "auto",
) -> list[tuple[str, dict[str, Any]]]:
    """Commands read without an AI. A cycle's preset may fill in what was not said, never stand in for what was:
    each number of the command has to be in the cycle, and in the right word."""
    calls = _parse_local(text, tools, path_mode=path_mode)
    if not any(name == "insert_conversational_block" for name, _ in calls):
        return calls
    low = _plain_numbers(text or "")

    def words(source: str) -> dict[str, float]:
        out: dict[str, float] = {}
        for c, (_name, args) in enumerate(_parse_local(source, tools, path_mode=path_mode)):
            for f, v in (args.get("fields") or {}).items():
                m = re.match(r"\s*[+-]?(\d+(?:\.\d+)?|\.\d+)", str(v))
                out[f"{c}{f}"] = float(m[1]) if m else 0.0
        return out
    def deep_or_across(before: str, after: str) -> tuple | None:
        deep = re.match(r"\s*(?:inch(?:es)?|in|\")?\s*deep\b", after) or re.search(r"\bdepth\s*(?:of\s*|to\s*)?[+-]?$", before)
        across = re.match(r"\s*(?:inch(?:es)?|in|\")?\s*(?:dia\w*|(?:bolt\s*)?circle\b)", after) or re.search(r"\bdia(?:meter)?\s*(?:of\s*)?$", before)
        return (bool(deep), bool(across)) if deep or across else None
    # what changes in the cycle when a number is said a little differently is what the number was taken for
    base, lost = words(low), []
    for m in re.finditer(_NUM, low):
        before, after, said = low[:m.start()], low[m.end():], float(m[1])
        if re.search(r"(?:\b[a-z]|\)|\(|/)$", before) and not re.search(r"\b[xyzrdklwfiajq]$", before):
            continue                                        # G5, N12, (X), T3: names, not sizes
        if re.match(r"\s*(?:deg|°|tpi|(?:inch\s*)?npt)", after) or re.search(r"\d/\d+-$|\d-$", before):
            continue
        if abs(said) in base.values() and not deep_or_across(before, after):
            continue                                        # it stands there as it was said
        deep, across = deep_or_across(before, after) or (False, False)
        other = words(before + f"{said * 1.25 + (0.0001 if said != int(said) else 0):.4f}".rstrip("0").rstrip(".") + after) if said != int(said) or said > 12 else words(f"{before}{int(said) + 1}{after}")
        changed = [f for f in base if abs(other.get(f, base[f]) - base[f]) > 1e-9]
        if not changed or (deep and not any(f[1:] in ("Z", "L") for f in changed)) or (across and any(f[1:] == "R" and abs(base[f] - said) < 1e-6 for f in changed)):
            lost.append(f"{said:g}")
    single = len(re.findall(r"[a-z]{2,}", low)) <= 12
    if lost or (path_mode == "auto" and (not single or re.search(r"\b(?:another|instead|leave|same|like that|never|not)\b", low))):
        return [("answer_operator_question", {"answer": "Without an AI only single commands and simple plates are understood" + (f" (not understood: {', '.join(lost)})" if lost else "") + ". Nothing was put in. Can you say it more simply, or choose an AI?"})]
    return calls


def _read_simple_part(raw: str) -> tuple[str, dict[str, Any]]:
    """A plate with a hole or a pocket in its middle and holes on a circle: what is understood without an AI.
    Each phrase it knows is taken out of the request; when anything but filler is left, nothing is made."""
    text = " " + _plain_numbers(raw) + " "
    text = re.sub(r"[,;!?]|\.(?!\d)", " ", text)
    metric = bool(re.search(r"\d\s*mm\b|\bmetric\b|millimet", text))
    mixed = metric and re.search(r"\binch|\d\s*in\b|\d\s*\"", text)
    text = re.sub(r"(?<=\d)\s*(?:mm|inch(?:es)?|in|\"|millimet\w*)(?=[\s,]|$)", " ", text)
    n = r"(\d+(?:\.\d+)?|\.\d+)"
    tools = re.findall(r"\bt\s?(\d+)\b", text)
    text = re.sub(r"\b(?:using|with)?\s*(?:tool\s*)?\bt\s?\d+\b", " ", text)
    materials = "alumin(?:i)?um|stainless(?: steel)?|(?:mild |cold rolled |hot rolled |alloy |tool |(?:pre-?hard |4140 |4340 |o1 |a2 |d2 |p20 )(?:tool )?)?steel|(?:gr[ae]y |ductile )?cast iron|ductile iron|titanium|brass|(?:aluminum )?bronze|copper|delrin|acetal|plastic|nylon|acrylic|(?:hard|soft)?wood|oak|maple|pine|plywood|mdf|tooling board|g-?10|fr-?4|phenolic|carbon (?:fiber|fibre|plate)|6061(?:-t\\d+)?|7075|1018|4140(?: ph)?|4340|o1|a2|d2|p20|304|316"
    material = re.search(rf"\b({materials})\b", text)
    text = re.sub(rf"\b(?:{materials})\b", " ", text)
    text = re.sub(r"\s+", " ", text)

    def take(pattern: str) -> re.Match | None:
        nonlocal text
        m = re.search(pattern, text)
        if m:
            text = text[:m.start()] + " | " + text[m.end():]
        return m
    through = r"(?: (?:all the way )?(?:through|thru))?"
    middle = r"(?: (?:in|through) the (?:middle|center|centre))?"
    features: list[dict[str, Any]] = []
    missing: list[str] = []
    m = take(rf" (\d+) (?:{n} (?:dia(?:meter)? )?)?(?:bolt |mounting )?holes(?: {n} deep)?{through}(?: (?:equally |evenly )?spaced)? on (?:an? )?(?:{n} )?(?:dia(?:meter)? )?(?:bolt )?circle(?: {n} deep)?{through}")
    if m:
        size, circle, depth = m[2], m[4], m[3] or m[5]
        tool = f"T{tools[-1]}" if tools and not size else None
        features.append({"type": "bolt_circle", "circle_dia": circle, "count": int(m[1]), "start_angle": 0, "depth": depth or "through", **({"dia": float(size)} if size else {}), **({"tool": tool} if tool else {})})
        missing += [*(["how big the holes are"] if not size and not tool else []), *(["how big the circle of holes is"] if not circle else [])]
    m = take(rf" (?:an? )?{n} (?:by|x) {n} (?:{n} deep )?pocket(?!s)(?: {n} deep)?{middle}") or take(rf" (?:an? )?pocket (?:of )?{n} (?:by|x) {n}(?: {n} deep)?{middle}")
    if m:
        depth = next((v for v in m.groups()[2:] if v), None)
        features.append({"type": "pocket", "size": [float(m[1]), float(m[2])], "depth": depth})
        missing += [] if depth else ["how deep the pocket is"]
    elif take(r" (?:an? )?pocket(?!s)"):
        missing += ["how big the pocket is", "how deep the pocket is"]
        features.append({})
    m = take(rf" (?:an? )?{n} (?:dia(?:meter)? )?(?:center |centre )?(?:bore|hole)(?!s)(?: {n} deep)?{through}{middle}")
    if m:
        features.append({"type": "hole", "dia": float(m[1]), "depth": m[2] or "through"})
    elif take(r" (?:an? )?(?:center |centre )?(?:bore|hole)(?= )"):
        missing.append("how big the hole is")
        features.append({})
    dims = take(rf" (?:an? )?{n} (?:by|x) {n}(?: (?:by|x) {n})?(?= )")
    thick = float(dims[3]) if dims and dims[3] else None
    if thick is None:
        m = take(rf" {n} thick(?= )") or take(rf" thickness (?:of )?{n}(?= )")
        thick = float(m[1]) if m else None
    missing = [*(["how long and wide it is"] if not dims else []), *(["how thick it is"] if thick is None else []), *missing]
    filler = {"a", "an", "the", "with", "and", "has", "make", "me", "please", "i", "need", "want", "of", "from", "it", "is", "to", "cut", "mill", "out", "in", "at", "using", "plate", "block", "part", "piece", "thick", "metric", "|"}
    rest = [w for w in dict.fromkeys(text.split()) if w not in filler]
    if mixed:
        rest.append("inches and mm in one request")
    if not features or rest:
        what = f" (not understood: {', '.join(rest)})" if rest else ""
        return "answer_operator_question", {"answer": "Without an AI only simple parts can be made: a plate with a hole or a pocket in the middle, and holes on a circle" + what + ". Nothing was made. Can you say it that way, or choose an AI?"}
    if missing:
        return "answer_operator_question", {"answer": f"Nothing was made yet. Can you say it again with {' and '.join([', '.join(missing[:-1]), missing[-1]] if len(missing) > 1 else missing)}?"}
    x, y = float(dims[1]), float(dims[2])
    for f in features:
        f.update({"at": [[x / 2, y / 2]]} if f["type"] == "hole" else {"center": [x / 2, y / 2]})
    return "generate_cad_and_cam_part", {"part_spec": {
        "name": "VOICECAD", "units": "mm" if metric else "inch", "material": material[1] if material else "aluminum", "origin": "corner",
        "stock": {"x": x, "y": y, "z": thick}, **({"tool": f"T{tools[0]}"} if tools else {}), "features": features}}


def _parse_local(
    text: str,
    tools: list[dict] | None = None,
    path_mode: str = "auto",
) -> list[tuple[str, dict[str, Any]]]:
    """Deterministic fallback parser for evaluating Path 1 & Path 2 offline."""
    raw = (text or "").strip()
    low = raw.lower()
    if not low:
        return []

    # Undo / Mode switches
    if re.search(r"\bundo\b", low):
        return [("undo_last_edit", {})]
    if re.search(r"\brenumber\b", low):
        return [("renumber_program", {})]
    m = re.search(r"\b(?:delete|remove)\s+(?:the\s+)?(?:(?:block|line)\s+n?|n)\s*(\d+(?:\.\d+)?)\b", low) or re.search(r"\b(?:delete|remove)\s+(\d+(?:\.\d+)?)\s*[.!]?$", low)
    if m:
        return [("delete_conversational_block", {"target_seq": m.group(1)})]
    has_explicit_ext_ref = _parse_explicit_ext_cycle(low, raw)[0] is not None
    for kw, mode in (
        ("graphics", "GRAPHICS"), ("program mode", "PROGRAM"), ("edit mode", "EDIT"),
        ("tool table", "TOOLS"), ("catalog", "CATALOG"), ("setup", "SETUP"), ("auto mode", "AUTO"),
    ):
        if kw in low and not has_explicit_ext_ref and not any(
            w in low for w in (
                "frame", "circle", "bolt", "plate", "block", "pocket", "bore",
                "slot", "bowl", "dish", "dome", "cone", "ellipse", "polygon",
                "hex", "keyway", "boss", "thread", "chamfer", "countersink",
                "grid", "line", "cavity", "facing",
            )
        ):
            return [("switch_crt_screen", {"mode": mode})]

    # Path 2 trigger: part description with stock/plate/bracket/block or CAD-CAM mode
    is_boss_with_stock = bool(
        "boss" in low
        and not any(w in low for w in ("plate", "part", "block", "bracket", "flange", "thick"))
    )
    is_part_desc = bool(
        path_mode == "cad_cam"
        or (
            path_mode == "auto"
            and not has_explicit_ext_ref
            and not is_boss_with_stock
            and any(w in low for w in ("plate", "part", "block", "bracket", "flange", "thick", "stock"))
        )
    )
    if is_part_desc:
        return [_read_simple_part(raw)]

    # Path 1: Direct ConvoMill Conversational Event Dictation
    # Normalize "minus two" -> "-2", "point five" -> ".5"
    norm_txt = re.sub(r"\bminus\s+(\d+(?:\.\d+)?|\.\d+)", r"-\1", low)
    norm_txt = re.sub(r"\bnegative\s+(\d+(?:\.\d+)?|\.\d+)", r"-\1", norm_txt)

    def _dir_choice(default: str = "0") -> str:
        if re.search(r"\b(?:ccw|counter[\s-]?clockwise|climb)\b", norm_txt):
            return "1"
        if re.search(r"\b(?:cw|clockwise|conventional)\b", norm_txt):
            return "0"
        return default

    def _maybe_tool_prefix() -> list[tuple[str, dict[str, Any]]]:
        t_m = re.search(r"\b(?:tool|t)\s*(\d+)\b", norm_txt)
        if t_m:
            return [("insert_conversational_block", {"event_id": "9", "fields": {"T": tool_word(int(t_m.group(1))), "S": "2000", "M": "3"}})]
        return []

    norm_txt = re.sub(r"(\d+(?:\.\d+)?|\.\d+)\s*(?:inch(?:es)?|in|\")?\s*deep\b", r"depth \1", norm_txt)       # "0.25 deep" is a depth of 0.25
    norm_txt = re.sub(r"\bdepth\s*(?:of\s*|to\s*)?(?=\d|\.\d)", "depth -", norm_txt)                                  # and a depth goes down
    ext_calls = _parse_local_extended_cycle_or_c(norm_txt, raw, _dir_choice)
    if ext_calls is not None:
        return _maybe_tool_prefix() + ext_calls

    if "frame mill" in norm_txt or "frame" in norm_txt:
        dims = re.search(r"(\d+(?:\.\d+)?|\.\d+)\s*(?:by|x|×)\s*(\d+(?:\.\d+)?|\.\d+)", norm_txt)
        w = dims.group(1) if dims else str(_extract_after(r"\bx\s*([+-]?\d+(?:\.\d+)?)", norm_txt) or "2.0")
        h = dims.group(2) if dims else str(_extract_after(r"\by\s*([+-]?\d+(?:\.\d+)?)", norm_txt) or "1.5")
        z_v = _extract_after(r"(?:depth|z)\s*(?:of\s*)?([+-]?(?:\d+(?:\.\d+)?|\.\d+))", norm_txt)
        r_v = _extract_after(r"(?:corner\s*)?(?:radius|r)\s*(?:of\s*)?(\d+(?:\.\d+)?|\.\d+)", norm_txt)
        f_v = _extract_after(r"(?:feed|f)\s*(\d+(?:\.\d+)?)", norm_txt)
        k_v = _extract_after(r"(?:stepdown|peck|k)\s*(\d+(?:\.\d+)?|\.\d+)", norm_txt)
        fields = {
            "X": str(w),
            "Y": str(h),
            "Z": str(z_v if z_v is not None else -0.25),
            "R": str(r_v if r_v is not None else 0.25),
            "W": "0.1",
            "G": "0" if "outline" in norm_txt or "frame only" in norm_txt else "7",
            "C": "1",
            "D": _dir_choice("0" if "outline" in norm_txt or "frame only" in norm_txt else "1"),
            "K": str(k_v if k_v is not None else 0.1),
            "F": str(f_v if f_v is not None else 15.0),
            "P": "6.0",
        }
        return _maybe_tool_prefix() + [("insert_conversational_block", {"event_id": "3", "fields": fields})]

    if "bolt circle" in norm_txt:
        h_v = _extract_after(r"(\d+)\s*holes?", norm_txt) or _extract_after(r"\bh\s*(\d+)", norm_txt) or 6
        across = _extract_after(r"(?:diameter|dia)\s*(?:of\s*)?(\d+(?:\.\d+)?|\.\d+)", norm_txt) or _extract_after(r"(\d+(?:\.\d+)?|\.\d+)\s*(?:inch(?:es)?|in|\")?\s*(?:dia\w*\s*)?(?:bolt\s*)?circle", norm_txt)
        r_v = _extract_after(r"\b(?:radius|r)\s*(?:of\s*)?(\d+(?:\.\d+)?|\.\d+)", norm_txt) or (across / 2 if across else 1.5)
        z_v = _extract_after(r"(?:depth|z)\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))", norm_txt) or -0.5
        x_v = _extract_after(r"\bx\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))", norm_txt) or 0.0
        y_v = _extract_after(r"\by\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))", norm_txt) or 0.0
        return _maybe_tool_prefix() + [(
            "insert_conversational_block",
            {
                "event_id": "5",
                "fields": {
                    "X": str(x_v), "Y": str(y_v), "R": str(r_v),
                    "A": "0.0", "H": str(int(h_v)), "G": "3",
                    "Z": str(z_v), "W": "0.1", "K": "0.1", "F": "8.0",
                },
            },
        )]

    if "circle mill" in norm_txt or "circle" in norm_txt:
        x_v = _extract_after(r"\bx\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))", norm_txt)
        y_v = _extract_after(r"\by\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))", norm_txt)
        r_v = _extract_after(r"(?:radius|r)\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))", norm_txt)
        z_v = _extract_after(r"(?:depth|z)\s*(?:of\s*)?([+-]?(?:\d+(?:\.\d+)?|\.\d+))", norm_txt)
        fields = {
            "X": str(x_v if x_v is not None else 1.0),
            "Y": str(y_v if y_v is not None else 1.0),
            "Z": str(z_v if z_v is not None else -0.25),
            "W": "0.05",
            "G": "7",
            "C": "1",
            "D": _dir_choice("1"),
            "K": "0.1",
            "F": "20.0",
            "P": "6.0",
        }
        if r_v is not None:
            fields["R"] = str(r_v)
        if "wall" in norm_txt:
            fields["L"] = "0.002/"
            fields["V"] = "10.0"
        return _maybe_tool_prefix() + [("insert_conversational_block", {"event_id": "4", "fields": fields})]

    if "position" in norm_txt or "rapid" in norm_txt:
        fields = {}
        for ax in ("x", "y", "z"):
            v = _extract_after(rf"\b{ax}\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))", norm_txt)
            if v is not None:
                fields[ax.upper()] = str(v)
        fields.setdefault("G", "0")
        return [("insert_conversational_block", {"event_id": "0", "fields": fields})]

    if "linear" in norm_txt or "line move" in norm_txt:
        fields = {}
        for ax in ("x", "y", "z", "f"):
            v = _extract_after(rf"\b{ax}\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))", norm_txt)
            if v is not None:
                fields[ax.upper()] = str(v)
        fields.setdefault("F", "15.0")
        return [("insert_conversational_block", {"event_id": "1", "fields": fields})]

    t_only = re.search(r"\btool\s*(\d+)\b", norm_txt)
    if t_only or "coolant" in norm_txt or "rpm" in norm_txt:
        fields = {}
        if t_only:
            fields["T"] = tool_word(int(t_only.group(1)))
            fields["E"] = "1"
        rpm = _extract_after(r"(\d+)\s*rpm", norm_txt) or _extract_after(r"\bs\s*(\d+)", norm_txt)
        if rpm:
            fields["S"] = str(int(rpm))
            fields["M"] = "3"
        if "coolant" in norm_txt and not fields:
            fields["M"] = "9" if "off" in norm_txt else "8"
        if fields:
            return [("insert_conversational_block", {"event_id": "9", "fields": fields})]

    return [("answer_operator_question", {"answer": f"Local parser did not match '{raw}'. Add a Gemini API key or use e.g. 'frame mill 3 by 2 depth -0.5' or '4 by 2.5 plate with 1 inch bore'."})]


# ---------------------------------------------------------------------------
# Lightweight RFC 6455 TLS WebSocket Client (zero extra dependencies)
# ---------------------------------------------------------------------------
def _encode_ws_frame(opcode: int, payload: bytes, mask_key: bytes | None = None) -> bytes:
    b0 = 0x80 | (opcode & 0x0F)
    n = len(payload)
    mask_bit = 0x80
    key = mask_key if (mask_key is not None and len(mask_key) == 4) else os.urandom(4)
    if n < 126:
        hdr = bytes([b0, mask_bit | n])
    elif n < 65536:
        hdr = struct.pack("!BBH", b0, mask_bit | 126, n)
    else:
        hdr = struct.pack("!BBQ", b0, mask_bit | 127, n)
    masked = bytes(b ^ key[i % 4] for i, b in enumerate(payload))
    return hdr + key + masked


def _recv_exact(sock, n: int) -> bytes:
    buf = bytearray()
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise EOFError("WebSocket closed")
        buf.extend(chunk)
    return bytes(buf)


def _decode_ws_frame(sock) -> tuple[bool, int, bytes]:
    b0, b1 = _recv_exact(sock, 2)
    fin = bool(b0 & 0x80)
    opcode = b0 & 0x0F
    masked = bool(b1 & 0x80)
    length = b1 & 0x7F
    if length == 126:
        length = struct.unpack("!H", _recv_exact(sock, 2))[0]
    elif length == 127:
        length = struct.unpack("!Q", _recv_exact(sock, 8))[0]
    mask_key = _recv_exact(sock, 4) if masked else b""
    payload = _recv_exact(sock, length) if length > 0 else b""
    if masked and mask_key:
        payload = bytes(b ^ mask_key[i % 4] for i, b in enumerate(payload))
    return fin, opcode, payload


class _SimpleTlsWebSocket:
    """Minimal thread-safe TLS RFC 6455 WebSocket client using Python stdlib."""

    def __init__(self, url: str, timeout_s: float = 12.0):
        self.url = url
        parsed = urlparse(url)
        host = parsed.hostname or ""
        port = parsed.port or (443 if parsed.scheme == "wss" else 80)
        path = parsed.path + (f"?{parsed.query}" if parsed.query else "")
        raw_sock = socket.create_connection((host, port), timeout=timeout_s)
        if parsed.scheme == "wss":
            ctx = ssl.create_default_context()
            self.sock = ctx.wrap_socket(raw_sock, server_hostname=host)
        else:
            self.sock = raw_sock
        self.sock.settimeout(None)
        self._send_lock = threading.Lock()
        self._closed = False

        ws_key = base64.b64encode(os.urandom(16)).decode("ascii")
        req = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {ws_key}\r\n"
            "Sec-WebSocket-Version: 13\r\n\r\n"
        )
        self.sock.sendall(req.encode("ascii"))
        resp_buf = bytearray()
        while b"\r\n\r\n" not in resp_buf:
            chunk = self.sock.recv(2048)
            if not chunk:
                raise ConnectionError("WebSocket handshake closed unexpectedly")
            resp_buf.extend(chunk)
        header_blk = resp_buf.split(b"\r\n\r\n", 1)[0].decode("latin1")
        status_line = header_blk.splitlines()[0]
        if "101" not in status_line:
            raise ConnectionError(f"WebSocket handshake failed: {status_line}")

    def send_text(self, text: str) -> None:
        frame = _encode_ws_frame(0x1, text.encode("utf-8"))
        with self._send_lock:
            if not self._closed:
                self.sock.sendall(frame)

    def recv_text(self) -> str | None:
        frag_buf = bytearray()
        frag_opcode = 0
        while not self._closed:
            fin, op, payload = _decode_ws_frame(self.sock)
            if op == 0x8:  # close
                self.close()
                return None
            if op == 0x9:  # ping -> pong
                with self._send_lock:
                    if not self._closed:
                        self.sock.sendall(_encode_ws_frame(0xA, payload))
                continue
            if op == 0xA:  # pong
                continue
            if op == 0x0:
                frag_buf.extend(payload)
                if fin:
                    return frag_buf.decode("utf-8", errors="replace")
            else:
                if fin:
                    return payload.decode("utf-8", errors="replace")
                frag_opcode = op
                frag_buf = bytearray(payload)
        return None

    def close(self) -> None:
        with self._send_lock:
            if self._closed:
                return
            self._closed = True
            try:
                self.sock.sendall(_encode_ws_frame(0x8, b""))
            except Exception:
                pass
            try:
                self.sock.close()
            except Exception:
                pass


# ---------------------------------------------------------------------------
# Path 1 + Path 2 Google Gemini PTT Client
# ---------------------------------------------------------------------------
class _CancelledError(Exception):
    """Raised internally when the operator cancels an in-flight Gemini request."""


class GeminiPttClient:
    """Single-turn audio/text Gemini API client with function calling & SSE streaming."""

    def __init__(self, proxy: _BridgeProxy, cfg: dict[str, Any] | None = None):
        self.proxy = proxy
        self.cfg = cfg or load_voice_config()
        self._history: list[dict[str, Any]] = []
        self._cancel_ev = threading.Event()
        self._resp_lock = threading.Lock()
        self._active_resp: Any = None

    def clear_history(self) -> None:
        self._history.clear()

    def _set_active_resp(self, resp: Any) -> None:
        with self._resp_lock:
            self._active_resp = resp

    def cancel(self) -> None:
        """Abort any active HTTP/SSE Gemini request cleanly."""
        self._cancel_ev.set()
        with self._resp_lock:
            resp = self._active_resp
        if resp is not None:
            raw = getattr(resp, "raw", None)
            fp = getattr(raw, "_fp", None) if raw is not None else None
            sock = (getattr(fp, "fp", None) if fp is not None else None) or getattr(raw, "_sock", None)
            for obj in (sock, fp, raw, resp):
                if obj is None:
                    continue
                fn = getattr(obj, "close", None)
                if callable(fn):
                    try:
                        fn()
                    except Exception:
                        pass

    @staticmethod
    def _merge_cand_part(merged: list[dict[str, Any]], part: dict[str, Any]) -> None:
        p = dict(part)
        if merged and set(merged[-1].keys()) <= {"text", "thought"} and set(p.keys()) <= {"text", "thought"}:
            if bool(merged[-1].get("thought")) == bool(p.get("thought")) and "text" in merged[-1] and "text" in p:
                merged[-1]["text"] = str(merged[-1]["text"]) + str(p["text"])
                return
        merged.append(p)

    def _consume_gemini_response(
        self,
        resp: Any,
        emit_prog: Callable[..., None],
        *,
        stream_reply: bool,
    ) -> tuple[dict[str, Any], list[dict[str, Any]], bool]:
        """Parse either an SSE stream or a JSON Gemini response into (cand_content, raw_parts, streamed_reply)."""
        hdrs = getattr(resp, "headers", None)
        ctype = hdrs.get("content-type", "") if hdrs is not None and hasattr(hdrs, "get") else ""
        is_sse = bool(getattr(resp, "ok", False) and isinstance(ctype, str) and "event-stream" in ctype.lower())

        merged_parts: list[dict[str, Any]] = []
        role = "model"
        got_stream_delta = False
        did_stream_reply = False

        if is_sse:
            for raw_ln in resp.iter_lines(decode_unicode=True):
                if self._cancel_ev.is_set():
                    raise _CancelledError()
                if raw_ln is None:
                    continue
                ln = raw_ln.decode("utf-8", errors="replace") if isinstance(raw_ln, (bytes, bytearray)) else str(raw_ln)
                s = ln.strip()
                if not s or s.startswith(":"):
                    continue
                if not s.startswith("data:"):
                    continue
                payload_str = s[5:].strip()
                if not payload_str or payload_str == "[DONE]":
                    continue
                chunk = json.loads(payload_str)
                cand = ((chunk.get("candidates") or [{}])[0]) or {}
                cc = cand.get("content") or {}
                if cc.get("role"):
                    role = str(cc["role"])
                for part in cc.get("parts") or []:
                    self._merge_cand_part(merged_parts, part)
                    if part.get("thought") and part.get("text"):
                        emit_prog("thought", text=str(part["text"]), stream=True)
                        got_stream_delta = True
                    elif part.get("text") and not part.get("thought") and "functionCall" not in part:
                        if stream_reply:
                            emit_prog("transcript", who="ai", text=str(part["text"]), stream=True)
                            got_stream_delta = True
                            did_stream_reply = True
            if self._cancel_ev.is_set():
                raise _CancelledError()
            if got_stream_delta:
                emit_prog("turn_complete")
        else:
            data = resp.json()
            cand = ((data.get("candidates") or [{}])[0]) or {}
            cc = cand.get("content") or {}
            if cc.get("role"):
                role = str(cc["role"])
            merged_parts = [dict(p) for p in (cc.get("parts") or [])]

        cand_content = {"role": role, "parts": merged_parts} if merged_parts else {}
        return cand_content, merged_parts, did_stream_reply

    def run_turn(
        self,
        *,
        wav_bytes: bytes = b"",
        text_prompt: str = "",
        path_mode: str = "auto",
        api_key: str | None = None,
        auto_load_cad: bool | None = None,
        on_progress: Callable[[dict[str, Any]], None] | None = None,
        dev_mode: bool = False,
        dev_session: DevAgentSession | None = None,
        on_reload_gui: Callable[[], None] | None = None,
        images: list[dict[str, str]] | None = None,
    ) -> dict[str, Any]:
        def _emit_prog(kind: str, **kw: Any) -> None:
            if callable(on_progress):
                try:
                    on_progress({"kind": kind, **kw})
                except Exception:
                    pass

        key = (resolve_gemini_api_key() if api_key is None else api_key).strip()
        auto_load = bool(self.cfg.get("auto_load_cad", True) if auto_load_cad is None else auto_load_cad)
        ctx = self.proxy.get_context()

        # Offline local fallback if no API key configured
        if not key:
            if images:
                return {"ok": False, "provider": "NONE", "error": "Reading a picture needs an AI: choose Claude, or give a Gemini key", "actions": []}
            if text_prompt.strip():
                _emit_prog("sys", message="Offline local parser (no Gemini API key)")
                calls = plan_change.simple(text_prompt) or parse_local_voice_command(text_prompt, ctx.get("tools"), path_mode=path_mode)
                results = []
                for cname, cargs in calls:
                    _emit_prog("tool", tool=cname, args=dict(cargs or {}))
                    res = execute_tool_call(
                        cname,
                        cargs,
                        self.proxy,
                        auto_load_cad=auto_load,
                        on_progress=on_progress,
                        dev_mode=dev_mode,
                        dev_session=dev_session,
                        on_reload_gui=on_reload_gui,
                    )
                    act = {"tool": cname, **res}
                    results.append(act)
                    _emit_prog("action", action=act)
                msgs = [r.get("message", "") for r in results if r.get("message")]
                return {
                    "ok": any(r.get("ok") for r in results),
                    "provider": "LOCAL PARSER (NO API KEY)",
                    "transcript": text_prompt.strip(),
                    "thoughts": [],
                    "reply": " | ".join(msgs) or "Done",
                    "actions": results,
                    "_streamed": callable(on_progress),
                }
            return {
                "ok": False,
                "provider": "NONE",
                "error": "No GEMINI_API_KEY configured (click ⚙ to add key, or type a command to test the local parser).",
                "actions": [],
            }

        model = (self.cfg.get("ptt_model") or DEFAULT_PTT_MODEL).strip()
        sys_inst = build_system_instruction(ctx, path_mode=path_mode, dev_mode=dev_mode)
        allowed = _allowed_tool_names(path_mode, dev_mode=dev_mode)
        tool_decls = list(GEMINI_TOOL_DECLARATIONS) + (list(DEV_TOOL_DECLARATIONS) if dev_mode else [])
        parts: list[dict[str, Any]] = []
        parts += [{"inlineData": {"mimeType": i["mime"], "data": i["data"]}} for i in images or []]
        if wav_bytes:
            parts.append({
                "inlineData": {
                    "mimeType": "audio/wav",
                    "data": base64.b64encode(wav_bytes).decode("ascii"),
                }
            })
            parts.append({
                "text": (
                    text_prompt.strip()
                    or "Listen to the CNC operator audio. First include the exact verbatim words they spoke "
                       "in tool arg 'spoken_transcript' (or start your text reply with 'Heard: \"<words>\"' if no "
                       "tool is called), then call the appropriate tool(s) and answer concisely."
                )
            })
        elif text_prompt.strip():
            parts.append({"text": text_prompt.strip()})
        else:
            return {"ok": False, "provider": "GEMINI", "error": "Empty audio and text input", "actions": []}

        gen_cfg: dict[str, Any] = {"temperature": 0.1}
        tl = str(self.cfg.get("thinking_level") or DEFAULT_THINKING_LEVEL).strip().upper()
        if tl in ("LOW", "MEDIUM", "HIGH"):
            gen_cfg["thinkingConfig"] = {"thinkingLevel": tl, "includeThoughts": True}

        self._cancel_ev.clear()
        turn_contents: list[dict[str, Any]] = list(self._history) + [{"role": "user", "parts": parts}]
        url = f"{REST_BASE_URL}/{model}:streamGenerateContent"
        _emit_prog(
            "sys",
            message=f"Gemini {model} ({tl} thinking{' + DEV' if dev_mode else ''}) processing..."
            if tl in ("LOW", "MEDIUM", "HIGH")
            else f"Gemini {model}{' (DEV)' if dev_mode else ''} processing...",
        )

        results: list[dict[str, Any]] = []
        texts: list[str] = []
        thoughts: list[str] = []
        spoken_transcript = ""
        seen_calls: set[tuple[str, str]] = set()
        max_steps = DEV_MAX_STEPS if dev_mode else CNC_MAX_STEPS
        # 15s TCP connect + 300s idle read timeout per SSE chunk so long thinking keeps alive
        req_timeout = (15.0, 300.0)
        resp_cap = 16000 if dev_mode else 8000
        hit_step_limit = False
        streamed_reply_final = False
        has_audio = bool(wav_bytes and not text_prompt.strip())

        def _cancelled_result() -> dict[str, Any]:
            _emit_prog("turn_complete")
            return {
                "ok": False,
                "cancelled": True,
                "provider": "GEMINI",
                "error": "Stopped by operator",
                "thoughts": thoughts,
                "actions": results,
                "_streamed": callable(on_progress),
                "_streamed_reply": False,
            }

        for step_idx in range(max_steps):
            if self._cancel_ev.is_set():
                return _cancelled_result()
            if dev_mode and step_idx > 0:
                _emit_prog("sys", message=f"DEV step {step_idx + 1}/{max_steps} (thinking)...")
            use_any = (step_idx == 0 and not dev_mode and path_mode in ("dictate", "cad_cam"))
            payload = {
                "systemInstruction": {"parts": [{"text": sys_inst}]},
                "contents": turn_contents,
                "tools": [{"functionDeclarations": tool_decls}],
                "toolConfig": {
                    "functionCallingConfig": {
                        "mode": "ANY" if use_any else "AUTO",
                        **({"allowedFunctionNames": allowed} if use_any else {}),
                    }
                },
                "generationConfig": gen_cfg,
            }
            resp = None
            cand_content: dict[str, Any] = {}
            cparts: list[dict[str, Any]] = []
            step_streamed_reply = False
            try:
                resp = requests.post(
                    url,
                    params={"alt": "sse"},
                    headers={"x-goog-api-key": key},
                    json=payload,
                    timeout=req_timeout,
                    stream=True,
                )
                self._set_active_resp(resp)
                if self._cancel_ev.is_set():
                    raise _CancelledError()
                # Graceful fallback if a model/endpoint rejects includeThoughts
                if (
                    not resp.ok
                    and resp.status_code == 400
                    and isinstance(gen_cfg.get("thinkingConfig"), dict)
                    and gen_cfg["thinkingConfig"].get("includeThoughts")
                ):
                    try:
                        resp.close()
                    except Exception:
                        pass
                    gen_cfg["thinkingConfig"].pop("includeThoughts", None)
                    resp = requests.post(
                        url,
                        params={"alt": "sse"},
                        headers={"x-goog-api-key": key},
                        json=payload,
                        timeout=req_timeout,
                        stream=True,
                    )
                    self._set_active_resp(resp)
                    if self._cancel_ev.is_set():
                        raise _CancelledError()

                if not resp.ok:
                    try:
                        err_data = resp.json()
                    except Exception:
                        err_data = {}
                    err_msg = ((err_data.get("error") or {}).get("message")) or f"HTTP {resp.status_code}"
                    if resp.status_code == 429 and "neon" in model.lower():
                        err_msg = (
                            f"Quota/billing required for {model} — switch to gemini-3.5-flash in ⚙ "
                            "or enable billing in Google AI Studio"
                        )
                    return {"ok": False, "provider": "GEMINI", "error": f"Gemini API error: {err_msg}", "actions": results}

                allow_live_reply = not (has_audio and step_idx == 0)
                cand_content, cparts, step_streamed_reply = self._consume_gemini_response(
                    resp,
                    _emit_prog,
                    stream_reply=allow_live_reply,
                )
            except _CancelledError:
                return _cancelled_result()
            except Exception as exc:
                if self._cancel_ev.is_set():
                    return _cancelled_result()
                return {"ok": False, "provider": "GEMINI", "error": ai_keys.hide(f"Gemini request error: {exc}"), "actions": results}
            finally:
                self._set_active_resp(None)
                if resp is not None:
                    try:
                        resp.close()
                    except Exception:
                        pass

            if step_streamed_reply:
                streamed_reply_final = True
            if cand_content:
                turn_contents.append(cand_content)

            hdrs = getattr(resp, "headers", None)
            ctype = hdrs.get("content-type", "") if hdrs is not None and hasattr(hdrs, "get") else ""
            was_sse = isinstance(ctype, str) and "event-stream" in ctype.lower()

            step_fn_responses: list[dict[str, Any]] = []
            step_acts: list[dict[str, Any]] = []
            step_has_dev = False
            step_reload_ok = False
            dup_detected = False

            for part in cparts:
                if self._cancel_ev.is_set():
                    return _cancelled_result()
                if part.get("thought") and part.get("text"):
                    th = str(part["text"]).strip()
                    if th:
                        thoughts.append(th)
                        if not was_sse:
                            _emit_prog("thought", text=th)
                elif "functionCall" in part:
                    fc = part["functionCall"]
                    fname = str(fc.get("name", ""))
                    fargs = dict(fc.get("args") or {})
                    spoken_raw = fargs.pop("spoken_transcript", None)
                    if spoken_raw and not spoken_transcript and not text_prompt.strip():
                        spoken_transcript = str(spoken_raw).strip()
                        if spoken_transcript:
                            _emit_prog("transcript", who="user", text=spoken_transcript, final=True)
                    sig = (fname, json.dumps(fargs, sort_keys=True, default=str))
                    if sig in seen_calls:
                        dup_detected = True
                    seen_calls.add(sig)
                    _emit_prog("tool", tool=fname, args=fargs)
                    res = execute_tool_call(
                        fname,
                        fargs,
                        self.proxy,
                        auto_load_cad=auto_load,
                        on_progress=on_progress,
                        dev_mode=dev_mode,
                        dev_session=dev_session,
                        on_reload_gui=on_reload_gui,
                    )
                    act = {"tool": fname, **res}
                    results.append(act)
                    step_acts.append(act)
                    _emit_prog("action", action=act)
                    if fname in DEV_TOOL_NAMES:
                        step_has_dev = True
                    if fname == "dev_reload_gui" and res.get("ok"):
                        step_reload_ok = True
                    resp_obj: dict[str, Any] = {
                        "ok": bool(res.get("ok")),
                        "message": str(res.get("message", "")),
                    }
                    for extra_k in (
                        "path", "files", "matches", "content", "output", "restored",
                        "job_id", "catalog_path", "diff", "status", "chat_log", "edit_count",
                    ):
                        if extra_k in res and res[extra_k] is not None:
                            val = res[extra_k]
                            resp_obj[extra_k] = val[:resp_cap] if isinstance(val, str) else val
                    step_fn_responses.append({
                        "functionResponse": {
                            "name": fname,
                            "response": resp_obj,
                        }
                    })
                elif part.get("text"):
                    texts.append(str(part["text"]).strip())

            if not step_fn_responses or dup_detected or step_reload_ok:
                break
            any_retryable_fail = any(
                (not a.get("ok")) and a.get("tool") in ("write_dp_program", "generate_cad_and_cam_part")
                for a in step_acts
            )
            if not step_has_dev and not any_retryable_fail:
                break
            if step_idx == max_steps - 1:
                hit_step_limit = True
                break
            turn_contents.append({"role": "user", "parts": step_fn_responses})

        reply = " ".join(texts).strip()
        if hit_step_limit and not reply:
            summary_tail = "; ".join(
                f"{r.get('tool')}: {r.get('message', '')}"
                for r in results[-5:]
                if r.get("message")
            )
            reply = (
                f"Reached {max_steps}-step tool limit after {len(results)} tool call(s)"
                + (f" ({summary_tail})" if summary_tail else "")
                + ". Say 'continue' to pick up from here."
            )
        if not text_prompt.strip():
            m_heard = re.match(
                r'^(?:\*\*)?Heard\s*:\s*(?:"([^"\n]+)"|\'([^\'\n]+)\'|([^\n]+))(?:\*\*)?\s*(?:\n+|$)',
                reply,
                flags=re.IGNORECASE,
            )
            if m_heard:
                heard_clean = (m_heard.group(1) or m_heard.group(2) or m_heard.group(3) or "").strip().strip("*").strip()
                if not spoken_transcript and heard_clean:
                    spoken_transcript = heard_clean
                    _emit_prog("transcript", who="user", text=spoken_transcript, final=True)
                reply = reply[m_heard.end():].strip()
        if wav_bytes and not text_prompt.strip() and not spoken_transcript:
            _emit_prog("transcript", who="user", text="(voice audio)", final=True)
        if not reply and results:
            reply = " | ".join(r.get("message", "") for r in results if r.get("message"))
            streamed_reply_final = False

        transcript_final = text_prompt.strip() or spoken_transcript or "(voice audio)"
        act_summ = "; ".join(f"{r.get('tool')}: {r.get('message', '')}" for r in results if r.get("message"))
        hist_model = (f"[{act_summ}] {reply}" if (act_summ and reply and reply != act_summ) else (reply or act_summ or "Done"))[:1600]
        self._history.append({"role": "user", "parts": [{"text": transcript_final}]})
        self._history.append({"role": "model", "parts": [{"text": hist_model}]})
        if len(self._history) > 32:
            self._history = self._history[-32:]

        return {
            "ok": True if (results or reply) else False,
            "provider": f"GEMINI ({model})",
            "transcript": transcript_final,
            "thoughts": thoughts,
            "reply": reply or "Done",
            "actions": results,
            "_streamed": callable(on_progress),
            "_streamed_reply": streamed_reply_final,
        }


# ---------------------------------------------------------------------------
# Google Gemini Live API (Bidirectional Streaming WebSocket Session)
# ---------------------------------------------------------------------------
class GeminiLiveSession:
    """Bidirectional Gemini Live API session with spoken readback & tool calls."""

    def __init__(
        self,
        proxy: _BridgeProxy,
        cfg: dict[str, Any] | None = None,
        *,
        on_status: Callable[[str], None] | None = None,
        on_transcript: Callable[[str, str], None] | None = None,
        on_thought: Callable[[str], None] | None = None,
        on_tool: Callable[[str, dict[str, Any]], None] | None = None,
        on_turn_complete: Callable[[], None] | None = None,
        on_action: Callable[[dict[str, Any]], None] | None = None,
        on_error: Callable[[str], None] | None = None,
        ws_factory: Callable[[str], Any] | None = None,
        enable_audio_out: bool = True,
    ):
        self.proxy = proxy
        self.cfg = cfg or load_voice_config()
        self.on_status = on_status
        self.on_transcript = on_transcript
        self.on_thought = on_thought
        self.on_tool = on_tool
        self.on_turn_complete = on_turn_complete
        self.on_action = on_action
        self.on_error = on_error
        self._ws_factory = ws_factory
        self._player = AudioPlayer(sample_rate=24000) if enable_audio_out else None
        self._ws = None
        self._thread: threading.Thread | None = None
        self._stop_ev = threading.Event()
        self.active = False
        self.setup_complete = threading.Event()
        self.path_mode = str(self.cfg.get("path_mode", "auto"))

    def start(self, api_key: str = "", path_mode: str = "auto") -> bool:
        if self.active:
            return True
        key = (api_key or resolve_gemini_api_key()).strip()
        if not key:
            msg = "Live Talk requires a GEMINI_API_KEY (click ⚙ to add key)."
            if self.on_error:
                self.on_error(msg)
            return False

        self.path_mode = path_mode
        self._stop_ev.clear()
        self.setup_complete.clear()
        model = (self.cfg.get("live_model") or DEFAULT_LIVE_MODEL).strip()
        if not model.startswith("models/"):
            model_uri = f"models/{model}"
        else:
            model_uri = model
        url = f"wss://{LIVE_WS_HOST}{LIVE_WS_PATH}?key={key}"

        try:
            self._ws = self._ws_factory(url) if self._ws_factory else _SimpleTlsWebSocket(url)
        except Exception as exc:
            if self.on_error:
                self.on_error(ai_keys.hide(f"Live connect failed: {exc}"))
            return False

        ctx = self.proxy.get_context()
        sys_inst = build_system_instruction(ctx, path_mode=path_mode)
        setup_msg = {
            "setup": {
                "model": model_uri,
                "generationConfig": {
                    "responseModalities": ["AUDIO"],
                    "speechConfig": {
                        "voiceConfig": {
                            "prebuiltVoiceConfig": {
                                "voiceName": str(self.cfg.get("voice_name") or DEFAULT_VOICE_NAME)
                            }
                        }
                    },
                },
                "systemInstruction": {"parts": [{"text": sys_inst}]},
                "tools": [{"functionDeclarations": GEMINI_TOOL_DECLARATIONS}],
                "inputAudioTranscription": {},
                "outputAudioTranscription": {},
            }
        }
        try:
            self._ws.send_text(json.dumps(setup_msg))
        except Exception as exc:
            self.stop()
            if self.on_error:
                self.on_error(f"Live setup send failed: {exc}")
            return False

        self.active = True
        if self.on_status:
            self.on_status("CONNECTING")
        self._thread = threading.Thread(target=self._recv_loop, daemon=True)
        self._thread.start()
        return True

    def send_audio_chunk(self, pcm16_16k: bytes) -> None:
        if not self.active or self._ws is None or not pcm16_16k:
            return
        msg = {
            "realtimeInput": {
                "mediaChunks": [{
                    "mimeType": "audio/pcm;rate=16000",
                    "data": base64.b64encode(pcm16_16k).decode("ascii"),
                }]
            }
        }
        try:
            self._ws.send_text(json.dumps(msg))
        except Exception:
            pass

    def send_text_turn(self, text: str) -> None:
        if not self.active or self._ws is None or not (text or "").strip():
            return
        msg = {
            "clientContent": {
                "turns": [{"role": "user", "parts": [{"text": text.strip()}]}],
                "turnComplete": True,
            }
        }
        try:
            self._ws.send_text(json.dumps(msg))
        except Exception as exc:
            if self.on_error:
                self.on_error(f"Live send failed: {exc}")

    def handle_server_message(self, msg: dict[str, Any]) -> None:
        """Process one decoded JSON server event (also exposed for unit testing)."""
        if "setupComplete" in msg:
            self.setup_complete.set()
            if self.on_status:
                self.on_status("LIVE")
            return

        sc = msg.get("serverContent")
        if isinstance(sc, dict):
            if sc.get("interrupted") and self._player is not None:
                self._player.flush()
            in_tr = sc.get("inputTranscription")
            if isinstance(in_tr, dict) and in_tr.get("text") and self.on_transcript:
                self.on_transcript("user", str(in_tr["text"]))
            out_tr = sc.get("outputTranscription")
            if isinstance(out_tr, dict) and out_tr.get("text") and self.on_transcript:
                self.on_transcript("ai", str(out_tr["text"]))
            mt = sc.get("modelTurn")
            if isinstance(mt, dict):
                for part in mt.get("parts") or ():
                    if part.get("thought") and part.get("text"):
                        if self.on_thought:
                            self.on_thought(str(part["text"]))
                    elif part.get("text") and self.on_transcript:
                        self.on_transcript("ai", str(part["text"]))
                    inline = part.get("inlineData")
                    if isinstance(inline, dict) and inline.get("data") and self._player is not None:
                        try:
                            pcm = base64.b64decode(inline["data"])
                            self._player.feed(pcm)
                        except Exception:
                            pass
            if sc.get("turnComplete") and self.on_turn_complete:
                self.on_turn_complete()

        tc = msg.get("toolCall")
        if isinstance(tc, dict):
            fcalls = tc.get("functionCalls") or []
            responses = []
            auto_cad = bool(self.cfg.get("auto_load_cad", True))
            for fc in fcalls:
                fid = str(fc.get("id", ""))
                fname = str(fc.get("name", ""))
                fargs = dict(fc.get("args") or {})
                fargs.pop("spoken_transcript", None)
                if self.on_tool:
                    self.on_tool(fname, fargs)
                res = execute_tool_call(
                    fname,
                    fargs,
                    self.proxy,
                    auto_load_cad=auto_cad,
                    on_progress=(
                        (lambda ev: self.on_thought(str(ev["message"])))
                        if (self.on_thought and callable(self.on_thought))
                        else None
                    ),
                )
                if self.on_action:
                    self.on_action({"tool": fname, **res})
                responses.append({
                    "id": fid,
                    "name": fname,
                    "response": {
                        "ok": bool(res.get("ok")),
                        "message": str(res.get("message", "")),
                        "seq": res.get("seq"),
                        "missing_fields": res.get("missing_fields", []),
                    },
                })
            if responses and self._ws is not None:
                try:
                    self._ws.send_text(json.dumps({"toolResponse": {"functionResponses": responses}}))
                except Exception:
                    pass

    def _recv_loop(self) -> None:
        try:
            while not self._stop_ev.is_set() and self._ws is not None:
                txt = self._ws.recv_text()
                if txt is None:
                    break
                try:
                    msg = json.loads(txt)
                except Exception:
                    continue
                if isinstance(msg, dict):
                    self.handle_server_message(msg)
        except Exception as exc:
            if not self._stop_ev.is_set() and self.on_error:
                self.on_error(ai_keys.hide(f"Live session ended: {exc}"))
        finally:
            self.active = False
            if self.on_status:
                self.on_status("IDLE")

    def stop(self) -> None:
        self._stop_ev.set()
        self.active = False
        if self._ws is not None:
            try:
                self._ws.close()
            except Exception:
                pass
            self._ws = None
        if self._player is not None:
            self._player.close()
        if self._thread is not None and self._thread.is_alive() and self._thread is not threading.current_thread():
            self._thread.join(timeout=1.0)
        self._thread = None


# ---------------------------------------------------------------------------
# Unified VoiceAssistantService (shared by both GUIs & sidecar server)
# ---------------------------------------------------------------------------
class VoiceAssistantService:
    """Thread-safe controller tying AudioRecorder + Gemini PTT + Live Talk together."""

    def __init__(self, *, bridge=None, core=None, ai_url: str = "http://127.0.0.1:8074"):
        self.proxy = _BridgeProxy(bridge=bridge, core=core, ai_url=ai_url)
        self.cfg = load_voice_config()
        self.recorder = AudioRecorder(sample_rate=16000)
        self._dictation: Any = None
        self._dictate_clock: Any = None
        self._rec_owner: Any = None
        self._heard_level, self._talk_id = 0.0, 0
        from claude_client import AssistantClient  # it extends GeminiPttClient, so not at the top

        self.ptt_client = AssistantClient(self.proxy, self.cfg)
        self.live_session: GeminiLiveSession | None = None
        self.path_mode: str = str(self.cfg.get("path_mode", "auto"))
        self.dev_mode: bool = False
        self.dev_session = DevAgentSession()
        self.on_reload_gui: Callable[[], None] | None = None
        self.state: str = "IDLE"  # IDLE | REC | BUSY | LIVE
        self.on_event: Callable[[dict[str, Any]], None] | None = None
        self.last_recording_path: Path | None = None
        self._lock = threading.Lock()
        self.changed_turn: tuple[str, int] | None = None        # the last turn that changed the program: (chat, its number)
        self.session_store = ChatSessionStore()
        active_meta = self.session_store.get_or_create_active_session()
        self.active_session_id: str = str(active_meta["id"])
        self.ptt_client._history = self.session_store.build_model_history(self.active_session_id)
        self._live_buf: dict[str, Any] = {"user": [], "ai": [], "thoughts": [], "actions": []}

    def set_dev_mode(self, enabled: bool) -> None:
        val = bool(enabled)
        if self.dev_mode == val:
            return
        self.dev_mode = val
        self.emit("dev_mode", enabled=val)
        self.emit(
            "sys",
            message=(
                "DEV MODE ON — Gemini can read/edit repo code, run tests & reload GUI (auto-backups active)"
                if val
                else "DEV MODE OFF — standard CNC voice programming"
            ),
        )

    def clear_history(self) -> None:
        self.new_session()

    def get_active_session_meta(self) -> dict[str, Any]:
        return self.session_store.get_session_meta(self.active_session_id) or self.session_store.get_or_create_active_session()

    def list_sessions(self, query: str = "", limit: int = 50) -> list[dict[str, Any]]:
        return self.session_store.list_sessions(query=query, limit=limit)

    def search_sessions(self, query: str, limit: int = 15) -> list[dict[str, Any]]:
        return self.session_store.search_sessions(query=query, limit=limit)

    def new_session(self, title: str = "") -> dict[str, Any]:
        meta = self.session_store.create_session(title=title)
        self.active_session_id = str(meta["id"])
        self.ptt_client._history = []
        self.emit("session_changed", session=meta)
        return meta

    def switch_session(self, session_id: str) -> dict[str, Any] | None:
        meta = self.session_store.set_active_session(session_id)
        if meta is None:
            return None
        self.active_session_id = str(meta["id"])
        self.ptt_client._history = self.session_store.build_model_history(self.active_session_id)
        self.emit("session_changed", session=meta)
        return meta

    def compact_current_session(self, *, keep_recent: int = 4) -> dict[str, Any]:
        out = self.session_store.compact_session(self.active_session_id, keep_recent=keep_recent)
        self.ptt_client._history = self.session_store.build_model_history(self.active_session_id)
        if out.get("compacted", 0) > 0:
            self.emit("sys", message=out.get("message", "Compacted session."))
            self.emit("session_updated", session=self.get_active_session_meta())
        else:
            self.emit("notice", message=out.get("message", "Session already compact."))
        return out

    def _record_turn(
        self,
        *,
        res: dict[str, Any],
        user_text: str = "",
        audio_file: str | None = None,
        kind: str = "turn",
        session_id: str | None = None,
    ) -> None:
        prog_name = ""
        if self.proxy.core is not None:
            prog_name = str(getattr(self.proxy.core, "prog_name", "") or "")
        elif self.proxy.bridge is not None:
            try:
                st = self.proxy.bridge.backend.poll()
                prog_name = str(getattr(st, "program_file", "") or "")
            except Exception:
                pass
        u = ai_keys.hide(str(res.get("transcript") or user_text or "")).strip()
        if not u and not res.get("reply") and not res.get("actions") and not res.get("error"):
            return
        chat = session_id or self.active_session_id
        meta = self.session_store.append_turn(
            chat,
            user_text=u,
            reply=str(res.get("reply") or ""),
            thoughts=list(res.get("thoughts") or []),
            actions=list(res.get("actions") or []),
            audio_file=audio_file,
            program_name=prog_name,
            mode=str(self.path_mode or "auto").upper(),
            provider=str(res.get("provider") or ""),
            model=str(res.get("model") or self.cfg.get("ptt_model") or DEFAULT_PTT_MODEL),
            cancelled=bool(res.get("cancelled")),
            error=str(res.get("error") or "") if not res.get("ok") else "",
            kind=kind,
        )
        if chat == self.active_session_id:
            self.ptt_client._history = self.session_store.build_model_history(chat)
        self.emit("session_updated", session=meta)

    def revert_last_dev_edit(self) -> dict[str, Any]:
        res = self.dev_session.revert_last_edit()
        self.emit("action", action={"tool": "dev_revert_last_edit", **res})
        return res

    def emit(self, kind: str, **payload: Any) -> None:
        cb = self.on_event
        if callable(cb):
            try:
                cb({"kind": kind, **payload})
            except Exception:
                pass

    def has_api_key(self) -> bool:
        return bool(resolve_gemini_api_key())

    def reload_config(self) -> None:
        self.cfg = load_voice_config()
        self.ptt_client.cfg = self.cfg

    def _on_ptt_progress(self, ev: dict[str, Any]) -> None:
        if isinstance(ev, dict) and callable(self.on_event):
            try:
                self.on_event(ev)
            except Exception:
                pass

    def start_ptt(self) -> bool:
        with self._lock:
            if self.state == "LIVE":
                return False
            if self.state in ("REC", "BUSY"):
                return True
            self.state = "REC"
        self.emit("state", state="REC")
        ok = self.recorder.start(
            on_level=lambda lvl: self.emit("level", level=lvl),
            on_error=lambda err: self._on_rec_error(err),
        )
        if not ok:
            with self._lock:
                self.state = "IDLE"
            self.emit("state", state="IDLE")
        else:
            self.emit("sys", message="Recording mic audio (PTT)...")
        return ok

    # ---- dictation: what is said stands in the page's box while it is said, and the page sends it like typed words
    DICTATE_S = 180.0

    def start_dictation(self) -> tuple[bool, str]:
        from dictation import Dictation  # noqa: E402  (it needs this module)
        key = resolve_gemini_api_key()
        if not key:
            return False, "To talk, put in a Gemini key (Keys and cost)"
        with self._lock:
            if self.state != "IDLE":
                return False, "The assistant is busy: wait for it, or stop it"
            self.state = "REC"
        self._heard_level = 0.0

        def level(v: float) -> None:
            self._heard_level = max(self._heard_level, v)
            self.emit("level", level=v)
        self.emit("state", state="REC")
        mine = self._dictation = self._rec_owner = Dictation(key, lambda text: self.emit("heard", text=text))
        self._talk_id += 1
        mine.id, mine.late = self._talk_id, b""
        if not self.recorder.start(on_chunk=mine.feed, on_level=level, on_error=self._on_rec_error):
            mine.close()
            self._dictation = None
            self._rec_over(mine)
            return False, self.recorder.last_error or "The microphone does not start"

        def enough() -> None:
            if self._dictation is mine and self.state == "REC":
                mine.late = self.recorder.stop()
                self._rec_over(mine)                       # (the page takes what was said until then)
        self._dictate_clock = threading.Timer(self.DICTATE_S, enough)
        self._dictate_clock.daemon = True
        self._dictate_clock.start()
        return True, "Listening"

    @property
    def talk_id(self) -> int:
        """Which dictation is under way, or waits to be taken; 0: none"""
        return getattr(self._dictation, "id", 0)

    def stop_dictation(self, talk: int = 0) -> tuple[str, str]:
        """(all that was said, ""), or ("", why not). talk: only that one, if it is still there"""
        with self._lock:
            if talk and talk != self.talk_id:
                return "", "That was ended on another page"
            mine, self._dictation = self._dictation, None
        if mine is None:
            return "", "Nothing was recorded"
        self._dictate_clock.cancel()
        try:
            if self.recorder.is_recording:
                time.sleep(0.25)                           # the end of the last word
            wav = mine.late or self.recorder.stop()
            if not wav:
                mine.close()
                return "", self.recorder.last_error or "Nothing was heard"
            said, why = mine.finish()
            if not said and (why or self._heard_level >= 0.012):          # no live link, or not to the end: the recording as a whole
                from claude_client import hear  # noqa: E402
                said, why = hear(wav, resolve_gemini_api_key(), str(self.cfg.get("ptt_model") or DEFAULT_PTT_MODEL))
            if said:
                return ai_keys.hide(said), ""
            return "", "The microphone hears nothing. Is it on, and is it the one that this computer's sound settings use?" if self._heard_level < 0.012 else why or "Nothing was understood: say it again"
        finally:
            self._rec_over(mine)

    def _rec_over(self, mine: Any) -> None:
        """Nothing is recorded any more, unless somebody else has begun meanwhile."""
        with self._lock:
            if self._rec_owner is not mine:
                return
            self._rec_owner = None
            if self.state == "REC":
                self.state = "IDLE"
        self.emit("state", state=self.state)

    def _on_rec_error(self, err: str) -> None:
        with self._lock:
            if self.state == "REC":
                self.state = "IDLE"
        self.emit("state", state="IDLE")
        self.emit("error", message=err)

    def _run_wav_turn(self, wav: bytes, *, intro_msg: str, audio_file: str | None = None) -> None:
        def _worker():
            try:
                self.emit("sys", message=intro_msg)
                self.proxy.model = None
                self.proxy.request = {"kind": "words", "text": "Spoken request", "chat": str(self.active_session_id or "")}
                res = self.ptt_client.run_turn(
                    wav_bytes=wav,
                    path_mode=self.path_mode,
                    auto_load_cad=bool(self.cfg.get("auto_load_cad", True)),
                    on_progress=self._on_ptt_progress,
                    dev_mode=self.dev_mode,
                    dev_session=self.dev_session,
                    on_reload_gui=self.on_reload_gui,
                )
                self._record_turn(res=res, audio_file=audio_file)
                self.emit("result", result=res)
            finally:
                with self._lock:
                    if self.state == "BUSY":
                        self.state = "IDLE"
                self.emit("state", state=self.state)

        threading.Thread(target=_worker, daemon=True).start()

    def stop_ptt_and_process(self) -> None:
        wav = self.recorder.stop()
        with self._lock:
            if self.state == "BUSY":
                return
            self.state = "BUSY"
        self.emit("state", state="BUSY")
        self.emit("level", level=0.0)

        if not wav:
            try:
                err = self.recorder.last_error or "Hold ● TALK while speaking (or enable Tap-to-Talk in ⚙)"
                self.emit("error", message=err)
            finally:
                with self._lock:
                    if self.state == "BUSY":
                        self.state = "IDLE"
                self.emit("state", state=self.state)
            return

        saved = save_ptt_recording(wav)
        if saved is not None:
            self.last_recording_path = saved
            intro = f"Saved {saved.name} ({len(wav) // 1024 or 1} KB) — uploading..."
        else:
            intro = f"Uploading {len(wav) // 1024 or 1} KB WAV audio..."
        self._run_wav_turn(wav, intro_msg=intro, audio_file=str(saved) if saved else None)

    def replay_recording(self, wav_path: Path | str | None = None) -> bool:
        """Resend the most recent (or chosen) saved PTT WAV recording without re-speaking."""
        target: Path | None = Path(wav_path) if wav_path else None
        if target is None and self.last_recording_path is not None and self.last_recording_path.is_file():
            target = self.last_recording_path
        if target is None:
            recs = list_ptt_recordings(limit=1)
            target = recs[0] if recs else None
        if target is None or not target.is_file():
            self.emit("notice", message="No saved voice recordings found yet.")
            return False
        try:
            wav = target.read_bytes()
        except OSError as exc:
            self.emit("error", message=f"Could not read saved recording {target.name}: {exc}")
            return False
        if not wav:
            self.emit("notice", message=f"Saved recording {target.name} is empty.")
            return False
        if self.state == "REC":
            self.recorder.stop()
        with self._lock:
            if self.state == "BUSY":
                self.emit("notice", message="Still processing previous request — click STOP to cancel it first.")
                return False
            self.state = "BUSY"
        self.last_recording_path = target
        self.emit("state", state="BUSY")
        self.emit("level", level=0.0)
        self._run_wav_turn(wav, intro_msg=f"Replaying {target.name} ({len(wav) // 1024 or 1} KB)...", audio_file=str(target))
        return True

    def submit_text_command(self, text: str, images: list[dict[str, str]] | None = None) -> None:
        clean = (text or "").strip()
        if not clean:
            return
        if self.state == "LIVE" and self.live_session is not None and self.live_session.active:
            self.emit("transcript", who="user", text=clean, final=True)
            self.live_session.send_text_turn(clean)
            return

        with self._lock:
            if self.state == "BUSY":
                self.emit("notice", message="Still processing previous request — click ■ STOP to cancel it first.")
                return
            self.state = "BUSY"
        self.emit("state", state="BUSY")
        self.emit("transcript", who="user", text=clean, final=True)
        chat = self.active_session_id
        core = self.proxy.core
        depth = len(core._voice_undo_stack) if core is not None else 0
        self.proxy.model = self.proxy.plan = None
        self.proxy.request = {"kind": "picture" if images else "words", "text": clean, "chat": str(chat or "")}

        def _worker():
            try:
                try:
                    res = self.ptt_client.run_turn(
                        chat=chat,
                        text_prompt=clean,
                        **({"images": images} if images else {}),
                        path_mode=self.path_mode,
                        auto_load_cad=bool(self.cfg.get("auto_load_cad", True)),
                        on_progress=self._on_ptt_progress,
                        dev_mode=self.dev_mode,
                        dev_session=self.dev_session,
                        on_reload_gui=self.on_reload_gui,
                    )
                except Exception as exc:  # noqa: BLE001  whatever it was, the person is told
                    res = {"ok": False, "provider": "", "transcript": clean, "error": f"The assistant stopped: {type(exc).__name__}: {exc}"[:400], "actions": []}
                self._record_turn(res=res, user_text=clean, session_id=chat)
                if core is not None and len(core._voice_undo_stack) > depth or any(a.get("ok") and a.get("tool") in ("generate_cad_and_cam_part", "write_dp_program") for a in res.get("actions") or []):
                    self.changed_turn = (chat, int((self.session_store.get_session_meta(chat) or {}).get("turn_count") or 0))
                self.emit("result", result=res)
            finally:
                with self._lock:
                    if self.state == "BUSY":
                        self.state = "IDLE"
                self.emit("state", state=self.state)

        threading.Thread(target=_worker, daemon=True).start()

    def toggle_live(self, enable: bool) -> bool:
        if not enable:
            self.stop_live()
            return False
        if self.state == "REC":
            self.recorder.stop()
        if self.live_session is not None and self.live_session.active:
            return True

        self._live_buf = {"user": [], "ai": [], "thoughts": [], "actions": []}

        def _on_live_tr(who: str, txt: str) -> None:
            key = "user" if who == "user" else "ai"
            self._live_buf[key].append(str(txt or ""))
            self.emit("transcript", who=who, text=txt, stream=True)

        def _on_live_th(txt: str) -> None:
            self._live_buf["thoughts"].append(str(txt or ""))
            self.emit("thought", text=txt, stream=True)

        def _on_live_act(act: dict[str, Any]) -> None:
            self._live_buf["actions"].append(dict(act or {}))
            self.emit("action", action=act)

        def _on_live_done() -> None:
            self.emit("turn_complete")
            buf = self._live_buf
            self._live_buf = {"user": [], "ai": [], "thoughts": [], "actions": []}
            utxt = "".join(buf["user"]).strip() or "(live audio)"
            atxt = "".join(buf["ai"]).strip()
            thtxt = "".join(buf["thoughts"]).strip()
            acts = list(buf["actions"])
            if utxt != "(live audio)" or atxt or acts:
                self._record_turn(
                    res={
                        "ok": True,
                        "transcript": utxt,
                        "reply": atxt,
                        "thoughts": [thtxt] if thtxt else [],
                        "actions": acts,
                        "provider": f"GEMINI LIVE ({self.cfg.get('live_model') or DEFAULT_LIVE_MODEL})",
                    },
                    user_text=utxt,
                    kind="live_turn",
                )

        sess = GeminiLiveSession(
            self.proxy,
            self.cfg,
            on_status=lambda st: self._on_live_status(st),
            on_transcript=_on_live_tr,
            on_thought=_on_live_th,
            on_tool=lambda name, args: self.emit("tool", tool=name, args=args),
            on_turn_complete=_on_live_done,
            on_action=_on_live_act,
            on_error=lambda err: (self.stop_live(), self.emit("error", message=err)),
        )
        ok = sess.start(path_mode=self.path_mode)
        if not ok:
            with self._lock:
                self.state = "IDLE"
            self.emit("state", state="IDLE")
            return False

        self.live_session = sess
        with self._lock:
            self.state = "LIVE"
        self.emit("state", state="LIVE")
        self.emit("sys", message="Connecting Gemini Live audio session...")
        # Stream mic audio to Live session (if mic unavailable, typed input still works in Live session!)
        self.recorder.start(
            on_chunk=lambda pcm: sess.send_audio_chunk(pcm),
            on_level=lambda lvl: self.emit("level", level=lvl),
            on_error=lambda err: self.emit("notice", message=f"Mic off ({err}); type below in Live Talk"),
        )
        return True

    def _on_live_status(self, st: str) -> None:
        if st == "IDLE":
            with self._lock:
                if self.state == "LIVE":
                    self.state = "IDLE"
            self.emit("state", state="IDLE")
            self.emit("sys", message="Live session closed")
        elif st == "LIVE":
            self.emit("notice", message="Gemini Live connected — speak or type anytime")

    def stop_live(self) -> None:
        self.recorder.stop()
        if self.live_session is not None:
            self.live_session.stop()
            self.live_session = None
        with self._lock:
            if self.state == "LIVE":
                self.state = "IDLE"
        self.emit("level", level=0.0)
        self.emit("state", state="IDLE")

    def cancel_current(self) -> bool:
        """Stop any in-flight Gemini PTT/DEV request, active recording, or Live session."""
        with self._lock:
            st = self.state
        if st == "BUSY":
            self.emit("sys", message="Stopping active Gemini request...")
            self.ptt_client.cancel()
            return True
        if st == "REC":
            with self._lock:
                mine, self._dictation, self._rec_owner = self._dictation, None, None
            self.recorder.stop()
            if mine is not None:
                self._dictate_clock.cancel()
                mine.close()
            with self._lock:
                if self.state == "REC":
                    self.state = "IDLE"
            self.emit("level", level=0.0)
            self.emit("state", state="IDLE")
            self.emit("sys", message="Recording cancelled.")
            return True
        if st == "LIVE":
            self.stop_live()
            self.emit("sys", message="Live session stopped.")
            return True
        return False

    def close(self) -> None:
        self.ptt_client.cancel()
        self.stop_live()
        self.recorder.stop()


def _read_clipboard_text() -> str:
    """Read clipboard text in WSL (powershell.exe) or Linux (wl-paste/xclip/xsel) without logging."""
    cmds = []
    if os.environ.get("WSL_DISTRO_NAME") and shutil.which("powershell.exe"):
        cmds.append(["powershell.exe", "-NoProfile", "-Command", "Get-Clipboard -Raw"])
    if shutil.which("wl-paste"):
        cmds.append(["wl-paste", "--no-newline"])
    if shutil.which("xclip"):
        cmds.append(["xclip", "-o", "-selection", "clipboard"])
    if shutil.which("xsel"):
        cmds.append(["xsel", "-ob"])
    for cmd in cmds:
        try:
            proc = subprocess.run(
                cmd,
                cwd=ai_keys.empty_folder(),
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                timeout=4.0,
                check=False,
            )
            if proc.returncode == 0 and proc.stdout.strip():
                return proc.stdout.strip()
        except Exception:
            continue
    return ""


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="ConvoMill Gemini Voice Assistant Sidecar")
    ap.add_argument("--ai-url", default="http://127.0.0.1:8074", help="AiCamBridge base URL")
    ap.add_argument("--port", type=int, default=8076, help="Local HTTP control port")
    ap.add_argument("--text", default="", help="Run one text turn and exit (for CLI testing)")
    ap.add_argument("--mode", choices=("auto", "dictate", "cad_cam"), default="auto")
    ap.add_argument("--set-key-clipboard", action="store_true", help="Save Gemini API key from clipboard (chmod 600)")
    args = ap.parse_args(argv)

    if args.set_key_clipboard:
        clip = _read_clipboard_text()
        if not clip:
            print("Clipboard is empty (copy your Gemini API key first).", file=sys.stderr)
            return 1
        save_gemini_api_key(clip)
        print(f"Saved Gemini API key (chmod 600) to {VOICE_KEY_FILE}")
        return 0

    proxy = _BridgeProxy(ai_url=args.ai_url)
    if args.text:
        client = GeminiPttClient(proxy)
        res = client.run_turn(text_prompt=args.text, path_mode=args.mode)
        print(json.dumps(res, indent=2))
        return 0 if res.get("ok") else 1

    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    svc = VoiceAssistantService(ai_url=args.ai_url)
    svc.path_mode = args.mode

    class SidecarHandler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):  # noqa: A002
            return

        def _send(self, code: int, obj: object) -> None:
            raw = json.dumps(obj, indent=2).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):
            if self.path == "/health":
                self._send(200, {"ok": True, "state": svc.state, "has_key": svc.has_api_key(), "path_mode": svc.path_mode})
                return
            self._send(404, {"ok": False, "error": "Not found"})

        def do_POST(self):
            length = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(length).decode("utf-8")) if length > 0 else {}
            if self.path == "/text":
                res = svc.ptt_client.run_turn(
                    text_prompt=str(body.get("text", "")),
                    path_mode=str(body.get("mode", svc.path_mode)),
                )
                self._send(200 if res.get("ok") else 400, res)
                return
            self._send(404, {"ok": False, "error": "Not found"})

    srv = ThreadingHTTPServer(("127.0.0.1", int(args.port)), SidecarHandler)
    print(f"[voice_assistant] Listening on http://127.0.0.1:{args.port} -> {args.ai_url}", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        svc.close()
        srv.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
