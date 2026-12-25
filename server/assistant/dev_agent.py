"""Opt-in repository code-editing Dev Agent for ConvoMill Console AI.

Provides guarded read/search/edit/test/revert/reload tools for Gemini when
the operator explicitly enables DEV mode in the VOICE / AI panel.
"""
from __future__ import annotations

import os
import pwd
import py_compile
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Callable

import folders
REPO_ROOT = folders.REPO


def _real_user_home() -> Path:
    try:
        pw_dir = pwd.getpwuid(os.getuid()).pw_dir
        if pw_dir:
            return Path(pw_dir)
    except Exception:
        pass
    return Path.home()


DEV_BACKUP_ROOT = _real_user_home() / ".cache" / "convomill-dev-backups"

DEV_AGENT_CONTEXT = """\
PROJECT CONTEXT (classic control LinuxCNC Simulator — Console GUI Focus):
- Primary GUI: `linuxcnc/convomill-native/can_panel_gtk.py` (`ConsoleWindow` with vector Cairo CRT on left, 3D Cairo toolpath + DRO HUD on right, 5-card bottom deck: Handwheel, Keypad, Cycle/Motion, Quick Controls + DRY RUN, and VOICE/AI panel). Launch flag: `--console --wayland --cairo-plot --can udp:127.0.0.1:19400 --ai-port 8074`.
- Key Modules:
  * `linuxcnc/convomill-native/can_panel_gtk.py`: Console window, 5-card deck, quick controls (`WORK`/`GFX`/`DRY RUN`/`SETTINGS`), HiDPI auto-scaling + `_apply_console_css`, `_on_key_press` (`Enter` stops active PTT recording), `_hot_reload_gui`.
  * `linuxcnc/convomill-native/voice_widget.py`: `VoiceControlPanel` GTK3 card (TALK/TAP/LIVE, AUTO/DICTATE/CAD->CAM/DEV pills, scrollable color-coded thinking & transcription log, popout log window `⤢`, settings `⚙`).
  * `server/assistant/voice_assistant.py`: `GeminiPttClient` (`gemini-4-neon`, HIGH thinking, multi-step tool loop), `GeminiLiveSession` (`gemini-4-live`), persistent `chat.log`, Path 1/Path 2/Dev tool routing.
  * `server/assistant/dev_agent.py`: Guarded repo Dev Agent tools (`dev_list_files`, `dev_search_code`, `dev_read_file`, `dev_edit_file`, `dev_multi_edit`, `dev_git_status_diff`, `dev_read_chat_log`, `dev_run_tests`, `dev_reload_gui`, `dev_revert_last_edit`).
  * `server/assistant/cad_cam_engine.py`: Build123D (`from build123d import *`, never OpenSCAD) CAD + deterministic shop-standard `.dp` CAM (`N1, N2...`, single `T<n>`, `(3)` Frame Mill `G7` for rect facing, `(4)` Circle Mill `G7` for circular facing, `(1)` point-to-point for odd shapes).
  * `linuxcnc/convomill-native/toolpath_view.py`: 3D Cairo backplot (`ISO/TOP Z/FRONT Y/SIDE X`, HUD DRO, soft limits box, CAD ghost wireframe, cutter trail & dry-run animation).
  * `linuxcnc/convomill-native/lcnc_backend.py`: LinuxCNC + `MockBackend`, merged Catalog (`~/.config/convomill-voice/programs`), `resolve_main_exec_line` (`o<dp_*>` call pinning).
  * `server/assistant/ai_bridge.py`: Local HTTP `/api/v1/*` bridge for voice/AI context & program edits.
  * `server/machine/`: `console_core.py` (state machine + dry-run engine + greyed-out `effective_field_defaults`), `crt_render.py` (vector Cairo phosphor CRT), `crt_window.py`, `gcode_preview.py` (tool-radius-accurate preview via `tool_diameters`).
  * `translator/dp_to_gcode/` & `linuxcnc/subroutines/dp_*.ngc`: Reference `.dp` -> `.ngc` compiler & LinuxCNC O-subroutines.
  * Tests: `linuxcnc/convomill-native/test_*.py` (`native`, `voice`), `linuxcnc/convomill-panel/test_*.py` (`panel`), `tests/translator/test_translator.py` (`translator`), `tests/run_e2e.sh` (`e2e`).
- Hard Invariants (DO NOT BREAK):
  1. Never modify `server/programs/`, `linuxcnc/practice-machine/tool.tbl`, `.git/`, or API keys.
  2. Never expose physical Cycle Start, Servo Enable, E-Stop release, Home, or Jog to AI tools (software-only GRAPHICS dry run is safe).
  3. At `1.0x` scale, `ConsoleWindow.can_panel.get_preferred_width()` MUST stay `<= 1600`, and `quick_card` width MUST stay `<= 364` and invariant across E-STOP / SERVO / DRY RUN.
  4. `_apply_console_css` MUST use `Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION + 1` (removing/re-adding the provider) so touchscreen CSS never overrides Console padding.
  5. `_compute_auto_scale` returns `1.0` when `min(w/1600, h/900) < 1.12`.
- Dev Workflow Tips:
  * Read up to 350 lines per `dev_read_file`, inspect recent operator logs with `dev_read_chat_log`, check `dev_git_status_diff` before large changes, batch multi-hunk edits in one file with `dev_multi_edit`, verify with `dev_run_tests`, then apply live with `dev_reload_gui`.\
"""

_FORBIDDEN_REL_PREFIXES = (
    Path(".git"),
    Path("server/programs"),
    Path("linuxcnc/practice-machine/tool.tbl"),
)
_SKIP_DIR_NAMES = frozenset({
    ".git",
    "__pycache__",
    ".pytest_cache",
    ".mypy_cache",
    "node_modules",
    "build",
    "dist",
})
_BINARY_SUFFIXES = frozenset({
    ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".mp4", ".mkv", ".wav",
    ".ogg", ".mp3", ".bin", ".so", ".o", ".a", ".pyc", ".pdf", ".step", ".stl",
})


def _is_forbidden_rel(rel: Path) -> str | None:
    if any(part.startswith(".git") and part == ".git" for part in rel.parts):
        return "Access to .git is forbidden."
    for pref in _FORBIDDEN_REL_PREFIXES:
        if rel == pref or rel.is_relative_to(pref):
            return f"Path {rel.as_posix()} is protected and cannot be accessed by Dev Agent."
    for part in rel.parts:
        low = part.lower()
        if "api_key" in low or low in (".env", "secrets.json"):
            return f"Sensitive credential path {rel.as_posix()} is forbidden."
    return None


def _resolve_repo_path(rel_path: str, *, allow_new: bool = False) -> Path:
    raw = (rel_path or "").strip()
    if not raw or "\x00" in raw:
        raise ValueError("Path must be non-empty.")
    candidate = Path(raw)
    if candidate.is_absolute():
        resolved = candidate.resolve()
    else:
        resolved = (REPO_ROOT / candidate).resolve()
    if not resolved.is_relative_to(REPO_ROOT):
        raise ValueError(f"Path escapes repository root: {rel_path}")
    rel = resolved.relative_to(REPO_ROOT)
    err = _is_forbidden_rel(rel)
    if err:
        raise ValueError(err)
    if resolved.suffix.lower() in _BINARY_SUFFIXES:
        raise ValueError(f"Binary file {rel.as_posix()} is not editable text.")
    if not allow_new and not resolved.exists():
        raise FileNotFoundError(f"File not found: {rel.as_posix()}")
    if resolved.exists():
        if resolved.is_file() and resolved.stat().st_size > 2 * 1024 * 1024:
            raise ValueError(f"File too large (>2 MB): {rel.as_posix()}")
        if resolved.is_file():
            try:
                resolved.read_text(encoding="utf-8")
            except UnicodeDecodeError as exc:
                raise ValueError(f"Non-UTF-8 file cannot be edited: {rel.as_posix()}") from exc
    return resolved


class DevAgentSession:
    """Stateful repo Dev Agent session with snapshots & syntax rollback."""

    def __init__(self, repo_root: Path | None = None, backup_root: Path | None = None):
        self.repo_root = (repo_root or REPO_ROOT).resolve()
        self.backup_root = backup_root or DEV_BACKUP_ROOT
        self._snapshots: list[list[dict[str, Any]]] = []
        self._modified_py: set[Path] = set()

    def _rel(self, p: Path) -> str:
        return p.resolve().relative_to(self.repo_root).as_posix()

    def _backup_to_disk(self, target: Path, raw_bytes: bytes | None) -> None:
        try:
            stamp = time.strftime("%Y%m%d-%H%M%S")
            bdir = self.backup_root / stamp
            rel = target.resolve().relative_to(self.repo_root)
            dst = bdir / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            if raw_bytes is None:
                dst.with_suffix(dst.suffix + ".new").write_text("CREATED\n", encoding="utf-8")
            else:
                dst.write_bytes(raw_bytes)
        except Exception:
            pass

    def list_files(self, subdir: str = "", pattern: str = "*.py") -> dict[str, Any]:
        sub = (subdir or "").strip()
        try:
            base = _resolve_repo_path(sub or ".", allow_new=False) if sub else self.repo_root
        except Exception as exc:
            return {"ok": False, "message": str(exc)}
        if not base.is_dir():
            return {"ok": False, "message": f"Not a directory: {sub or '.'}"}
        pat = (pattern or "*.py").strip() or "*.py"
        results: list[str] = []
        for cur, dirs, files in os.walk(base):
            cur_p = Path(cur)
            dirs[:] = sorted(
                d for d in dirs
                if d not in _SKIP_DIR_NAMES
                and _is_forbidden_rel((cur_p / d).resolve().relative_to(self.repo_root)) is None
            )
            for fn in sorted(files):
                fp = cur_p / fn
                rel = fp.resolve().relative_to(self.repo_root)
                if _is_forbidden_rel(rel) is not None:
                    continue
                if fp.match(pat):
                    results.append(rel.as_posix())
                    if len(results) >= 150:
                        return {
                            "ok": True,
                            "files": results,
                            "truncated": True,
                            "message": f"Found {len(results)}+ files (truncated at 150).",
                        }
        return {
            "ok": True,
            "files": results,
            "truncated": False,
            "message": f"Listed {len(results)} file(s) matching '{pat}'.",
        }

    def search_code(self, query: str, subdir: str = "server/assistant") -> dict[str, Any]:
        q = (query or "").strip()
        if not q:
            return {"ok": False, "message": "search_code requires non-empty query."}
        sub = (subdir or "server/assistant").strip()
        try:
            base = _resolve_repo_path(sub, allow_new=False)
        except Exception as exc:
            return {"ok": False, "message": str(exc)}

        matches: list[str] = []
        rg_bin = shutil.which("rg")
        if rg_bin:
            cmd = [
                rg_bin, "-n", "--no-heading", "--color=never",
                "--glob", "!.git/**",
                "--glob", "!server/programs/**",
                "--glob", "!linuxcnc/practice-machine/tool.tbl",
                "--glob", "!*api_key*",
                "--", q, str(base),
            ]
            try:
                proc = subprocess.run(cmd, cwd=str(self.repo_root), capture_output=True, text=True, timeout=15)
                for line in (proc.stdout or "").splitlines():
                    p_part, _, rest = line.partition(":")
                    if not rest:
                        continue
                    try:
                        rel_str = Path(p_part).resolve().relative_to(self.repo_root).as_posix()
                    except Exception:
                        rel_str = p_part
                    matches.append(f"{rel_str}:{rest[:220]}")
                    if len(matches) >= 80:
                        break
            except Exception as exc:
                return {"ok": False, "message": f"Search failed: {exc}"}
        else:
            for root_dir, dirs, files in os.walk(base):
                rp = Path(root_dir)
                dirs[:] = [d for d in dirs if d not in _SKIP_DIR_NAMES]
                for fn in files:
                    fp = rp / fn
                    rel = fp.resolve().relative_to(self.repo_root)
                    if _is_forbidden_rel(rel) or fp.suffix.lower() in _BINARY_SUFFIXES:
                        continue
                    try:
                        for idx, ln in enumerate(fp.read_text(encoding="utf-8").splitlines(), 1):
                            if q in ln:
                                matches.append(f"{rel.as_posix()}:{idx}: {ln.strip()[:220]}")
                                if len(matches) >= 80:
                                    break
                    except Exception:
                        pass
                    if len(matches) >= 80:
                        break
                if len(matches) >= 80:
                    break
        return {
            "ok": True,
            "matches": matches,
            "message": f"Found {len(matches)} match(es) for '{q}'.",
        }

    def read_file(self, path: str, start_line: int = 1, end_line: int = 250) -> dict[str, Any]:
        try:
            target = _resolve_repo_path(path, allow_new=False)
        except Exception as exc:
            return {"ok": False, "message": str(exc)}
        if not target.is_file():
            return {"ok": False, "message": f"Not a regular file: {path}"}
        lines = target.read_text(encoding="utf-8").splitlines()
        tot = len(lines)
        s = max(1, int(start_line or 1))
        e = min(tot, max(s, min(int(end_line or (s + 249)), s + 349)))
        numbered = "\n".join(f"{i}: {lines[i - 1]}" for i in range(s, e + 1))
        rel = self._rel(target)
        return {
            "ok": True,
            "path": rel,
            "start_line": s,
            "end_line": e,
            "total_lines": tot,
            "content": numbered,
            "message": f"Read {rel} lines {s}-{e} of {tot}.",
        }

    def edit_file(self, path: str, target: str, replacement: str) -> dict[str, Any]:
        try:
            fp = _resolve_repo_path(path, allow_new=(target == ""))
        except Exception as exc:
            return {"ok": False, "message": str(exc)}

        existed = fp.exists()
        orig_text: str | None = fp.read_text(encoding="utf-8") if existed else None
        orig_bytes: bytes | None = fp.read_bytes() if existed else None

        if not existed:
            if target != "":
                return {"ok": False, "message": f"Cannot edit missing file {path} with non-empty target."}
            new_text = replacement
        else:
            assert orig_text is not None
            if not target:
                return {"ok": False, "message": "edit_file requires exact target text for existing files."}
            cnt = orig_text.count(target)
            if cnt == 0:
                return {"ok": False, "message": f"Target text not found in {self._rel(fp)}."}
            if cnt > 1:
                return {
                    "ok": False,
                    "message": f"Target text matched {cnt} places in {self._rel(fp)}; include surrounding lines so it is unique.",
                }
            new_text = orig_text.replace(target, replacement, 1)

        fp.parent.mkdir(parents=True, exist_ok=True)
        self._backup_to_disk(fp, orig_bytes)
        fp.write_text(new_text, encoding="utf-8")

        if fp.suffix.lower() == ".py":
            try:
                py_compile.compile(str(fp), doraise=True)
            except py_compile.PyCompileError as exc:
                if existed and orig_text is not None:
                    fp.write_text(orig_text, encoding="utf-8")
                elif not existed and fp.exists():
                    fp.unlink()
                return {
                    "ok": False,
                    "message": f"Syntax check failed; auto-rolled back {self._rel(fp)}: {exc.msg}",
                }
            self._modified_py.add(fp)

        self._snapshots.append([{"path": fp, "existed": existed, "content": orig_text}])
        return {
            "ok": True,
            "path": self._rel(fp),
            "message": f"Updated {self._rel(fp)} (syntax verified; backup saved).",
        }

    def multi_edit(self, path: str, edits: list[dict[str, str]]) -> dict[str, Any]:
        if not isinstance(edits, list) or not edits:
            return {"ok": False, "message": "multi_edit requires a non-empty list of {target, replacement} edits."}
        try:
            fp = _resolve_repo_path(path, allow_new=False)
        except Exception as exc:
            return {"ok": False, "message": str(exc)}
        if not fp.is_file():
            return {"ok": False, "message": f"File not found: {path}"}
        orig_text = fp.read_text(encoding="utf-8")
        orig_bytes = fp.read_bytes()
        rel = self._rel(fp)

        # Validate every edit matches uniquely before mutating
        new_text = orig_text
        for idx, ed in enumerate(edits, start=1):
            if not isinstance(ed, dict):
                return {"ok": False, "message": f"Edit #{idx} must be a dict with 'target' and 'replacement'."}
            tgt = str(ed.get("target") or "")
            rep = str(ed.get("replacement") if ed.get("replacement") is not None else "")
            if not tgt:
                return {"ok": False, "message": f"Edit #{idx} has empty target."}
            cnt = new_text.count(tgt)
            if cnt == 0:
                return {"ok": False, "message": f"Edit #{idx} target not found in {rel}; no changes written."}
            if cnt > 1:
                return {"ok": False, "message": f"Edit #{idx} matched {cnt} locations in {rel}; no changes written."}
            new_text = new_text.replace(tgt, rep, 1)

        self._backup_to_disk(fp, orig_bytes)
        fp.write_text(new_text, encoding="utf-8")
        if fp.suffix.lower() == ".py":
            try:
                py_compile.compile(str(fp), doraise=True)
            except py_compile.PyCompileError as exc:
                fp.write_text(orig_text, encoding="utf-8")
                return {
                    "ok": False,
                    "message": f"Syntax check failed after {len(edits)} edits; auto-rolled back {rel}: {exc.msg}",
                }
            self._modified_py.add(fp)
        self._snapshots.append([{"path": fp, "existed": True, "content": orig_text}])
        return {
            "ok": True,
            "path": rel,
            "edit_count": len(edits),
            "message": f"Applied {len(edits)} edit(s) to {rel} (syntax verified; backup saved).",
        }

    def git_status_diff(self, path: str = "") -> dict[str, Any]:
        rel_filter = (path or "").strip()
        if rel_filter:
            try:
                fp = _resolve_repo_path(rel_filter, allow_new=False)
                rel_filter = self._rel(fp)
            except Exception as exc:
                return {"ok": False, "message": str(exc)}
        try:
            st_proc = subprocess.run(
                ["git", "status", "-s"],
                cwd=str(self.repo_root),
                capture_output=True,
                text=True,
                timeout=10,
            )
            diff_cmd = ["git", "diff", "--", rel_filter] if rel_filter else ["git", "diff", "--stat"]
            df_proc = subprocess.run(
                diff_cmd,
                cwd=str(self.repo_root),
                capture_output=True,
                text=True,
                timeout=15,
            )
        except Exception as exc:
            return {"ok": False, "message": f"git inspection failed: {exc}"}
        status_txt = (st_proc.stdout or "").strip()
        diff_txt = (df_proc.stdout or "").strip()
        if len(diff_txt) > 12000:
            diff_txt = diff_txt[:12000] + "\n... [diff truncated at 12000 chars]"
        return {
            "ok": True,
            "status": status_txt or "(clean)",
            "diff": diff_txt or "(no unstaged diff)",
            "message": f"Git status ({len(status_txt.splitlines())} entries) & diff{' for ' + rel_filter if rel_filter else ' stat'}.",
        }

    def read_chat_log(self, lines: int = 120) -> dict[str, Any]:
        n = max(1, min(400, int(lines or 120)))
        try:
            from voice_assistant import get_chat_log_path, read_recent_chat_log
            log_p = get_chat_log_path()
            content = read_recent_chat_log(max_lines=n)
        except Exception:
            import settings
            log_p = settings.voice() / "chat.log"
            if log_p.is_file():
                all_lines = log_p.read_text(encoding="utf-8", errors="replace").splitlines()
                content = "\n".join(all_lines[-n:])
            else:
                content = ""
        if not content:
            return {"ok": True, "path": str(log_p), "chat_log": "", "message": f"No chat log entries yet at {log_p}."}
        return {
            "ok": True,
            "path": str(log_p),
            "chat_log": content,
            "message": f"Read last {len(content.splitlines())} line(s) from {log_p.name}.",
        }

    def revert_last_edit(self) -> dict[str, Any]:
        if not self._snapshots:
            return {"ok": False, "message": "No Dev Agent edits in this session to revert."}
        snap = self._snapshots.pop()
        restored: list[str] = []
        for entry in reversed(snap):
            fp: Path = entry["path"]
            if entry["existed"]:
                fp.write_text(str(entry["content"]), encoding="utf-8")
            elif fp.exists():
                fp.unlink()
            restored.append(self._rel(fp))
        return {
            "ok": True,
            "restored": restored,
            "message": f"Reverted edit on {', '.join(restored)}.",
        }

    def run_tests(self, suite: str = "voice") -> dict[str, Any]:
        s = (suite or "voice").strip().lower()
        lcnc_env = folders.REPO / "linuxcnc/get-linuxcnc/lcnc-env.sh"
        suite_cmds = {
            "voice": ["bash", str(folders.REPO / "linuxcnc/get-linuxcnc/lcnc-env.sh"), "python3", "tests/python_tests.py", "=test_plan_change", "=test_claude_key"],
            "native": ["bash", str(folders.REPO / "linuxcnc/get-linuxcnc/lcnc-env.sh"), "python3", "tests/python_tests.py", "=test_plan_change", "=test_claude_key", "=test_examples"],
            "panel": [sys.executable, "tests/python_tests.py", "=test_console_core", "=test_sim_timing"],
            "translator": [sys.executable, "tests/python_tests.py", "=test_translator"],
            "ui": ["bash", str(folders.REPO / "linuxcnc/get-linuxcnc/lcnc-env.sh"), "python3", "tests/python_tests.py", "=test_program_list", "=test_own_programs"],
            "e2e": ["bash", "tests/run_e2e.sh"],
        }
        if s == "all":
            order = ("voice", "native", "panel", "translator")
            tails: list[str] = []
            for sub_s in order:
                sub_res = self.run_tests(sub_s)
                tails.append(f"=== {sub_s}: {sub_res['message']} ===\n{sub_res.get('output', '')}")
                if not sub_res.get("ok"):
                    return {
                        "ok": False,
                        "returncode": sub_res.get("returncode", 1),
                        "output": "\n".join(tails)[-12000:],
                        "message": f"Test suite '{s}' FAILED at '{sub_s}'.",
                    }
            return {
                "ok": True,
                "returncode": 0,
                "output": "\n".join(tails)[-12000:],
                "message": "Tests 'all' (voice, native, panel, translator) PASSED.",
            }
        cmd = suite_cmds.get(s)
        if cmd is None:
            return {"ok": False, "message": f"Unknown test suite '{suite}'; choose voice, native, panel, translator, ui, e2e, or all."}

        sub_env = os.environ.copy()
        real_home = _real_user_home()
        if not (Path(sub_env.get("HOME", "")) / "opt" / "linuxcnc-2.9.4").exists() and (real_home / "opt" / "linuxcnc-2.9.4").exists():
            sub_env["HOME"] = str(real_home)
        try:
            proc = subprocess.run(cmd, cwd=str(self.repo_root), env=sub_env, capture_output=True, text=True, timeout=90)
        except subprocess.TimeoutExpired:
            return {"ok": False, "message": f"Test suite '{s}' timed out after 90s."}
        combined = "\n".join(filter(None, [proc.stdout.strip(), proc.stderr.strip()]))
        tail = "\n".join(combined.splitlines()[-60:])
        return {
            "ok": proc.returncode == 0,
            "returncode": proc.returncode,
            "output": tail,
            "message": f"Tests '{s}' {'PASSED' if proc.returncode == 0 else f'FAILED (rc={proc.returncode})'}.",
        }

    def reload_gui(self, on_reload_gui: Callable[[], None] | None) -> dict[str, Any]:
        for py_path in sorted(self._modified_py):
            if py_path.exists():
                try:
                    py_compile.compile(str(py_path), doraise=True)
                except py_compile.PyCompileError as exc:
                    return {
                        "ok": False,
                        "message": f"Cannot reload GUI — syntax error in {self._rel(py_path)}: {exc.msg}",
                    }
        if not callable(on_reload_gui):
            return {"ok": False, "message": "GUI live reload callback is unavailable in this mode."}
        # A console may refuse the reload (e.g. machine powered and LIVE, or a program running):
        # it then returns the reason as a string instead of None.
        refusal = on_reload_gui()
        if isinstance(refusal, str) and refusal.strip():
            return {"ok": False, "message": f"GUI reload refused: {refusal.strip()}"}
        return {"ok": True, "message": "Triggered live Console GUI reload to apply code changes."}


DEV_TOOL_DECLARATIONS: list[dict[str, Any]] = [
    {
        "name": "dev_list_files",
        "description": "Dev Mode: List source files inside the convomill-fpga repository.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "subdir": {"type": "STRING", "description": "Repo-relative subdir, e.g. 'server/assistant'"},
                "pattern": {"type": "STRING", "description": "Glob pattern, e.g. '*.py' or '*.dp'"},
                "spoken_transcript": {"type": "STRING", "description": "Verbatim spoken words when input is audio"},
            },
        },
    },
    {
        "name": "dev_search_code",
        "description": "Dev Mode: Search codebase lines with ripgrep/substring match inside repo.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "query": {"type": "STRING", "description": "Exact symbol or text to search"},
                "subdir": {"type": "STRING", "description": "Optional subdir, defaults to 'server/assistant'"},
                "spoken_transcript": {"type": "STRING", "description": "Verbatim spoken words when input is audio"},
            },
            "required": ["query"],
        },
    },
    {
        "name": "dev_read_file",
        "description": "Dev Mode: Read numbered lines (up to 350) from a repository file.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "path": {"type": "STRING", "description": "Repo-relative file path"},
                "start_line": {"type": "INTEGER", "description": "1-based start line"},
                "end_line": {"type": "INTEGER", "description": "1-based end line (max start_line+349)"},
                "spoken_transcript": {"type": "STRING", "description": "Verbatim spoken words when input is audio"},
            },
            "required": ["path"],
        },
    },
    {
        "name": "dev_edit_file",
        "description": "Dev Mode: Replace an exact unique snippet in a repository file (auto-backs up and verifies Python syntax).",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "path": {"type": "STRING", "description": "Repo-relative file path"},
                "target": {"type": "STRING", "description": "Exact existing snippet to replace (empty only for a new file)"},
                "replacement": {"type": "STRING", "description": "Replacement text"},
                "spoken_transcript": {"type": "STRING", "description": "Verbatim spoken words when input is audio"},
            },
            "required": ["path", "target", "replacement"],
        },
    },
    {
        "name": "dev_multi_edit",
        "description": "Dev Mode: Atomically apply multiple {target, replacement} edits to one file in a single round.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "path": {"type": "STRING", "description": "Repo-relative file path"},
                "edits": {
                    "type": "ARRAY",
                    "description": "List of {target, replacement} dicts to apply in order",
                    "items": {
                        "type": "OBJECT",
                        "properties": {
                            "target": {"type": "STRING"},
                            "replacement": {"type": "STRING"},
                        },
                        "required": ["target", "replacement"],
                    },
                },
                "spoken_transcript": {"type": "STRING", "description": "Verbatim spoken words when input is audio"},
            },
            "required": ["path", "edits"],
        },
    },
    {
        "name": "dev_git_status_diff",
        "description": "Dev Mode: Inspect read-only `git status -s` and `git diff --stat` (or `git diff` for one path).",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "path": {"type": "STRING", "description": "Optional repo-relative file path for full file diff"},
                "spoken_transcript": {"type": "STRING", "description": "Verbatim spoken words when input is audio"},
            },
        },
    },
    {
        "name": "dev_read_chat_log",
        "description": "Dev Mode: Read recent VOICE / AI chat log entries (thoughts, transcripts, tool calls, errors) from chat.log.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "lines": {"type": "INTEGER", "description": "Number of recent log lines to return (default 120, max 400)"},
                "spoken_transcript": {"type": "STRING", "description": "Verbatim spoken words when input is audio"},
            },
        },
    },
    {
        "name": "dev_run_tests",
        "description": "Dev Mode: Run automated verification unit tests ('voice', 'native', 'panel', 'translator', 'ui', 'e2e', or 'all').",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "suite": {"type": "STRING", "description": "Test suite: 'voice', 'native', 'panel', 'translator', 'ui', 'e2e', or 'all'"},
                "spoken_transcript": {"type": "STRING", "description": "Verbatim spoken words when input is audio"},
            },
        },
    },
    {
        "name": "dev_reload_gui",
        "description": "Dev Mode: Verify modified Python modules compile and hot-reload the running Console GUI.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "spoken_transcript": {"type": "STRING", "description": "Verbatim spoken words when input is audio"},
            },
        },
    },
    {
        "name": "dev_revert_last_edit",
        "description": "Dev Mode: Roll back the most recent Dev Agent file edit to its pre-edit snapshot.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "spoken_transcript": {"type": "STRING", "description": "Verbatim spoken words when input is audio"},
            },
        },
    },
]

DEV_TOOL_NAMES = frozenset(d["name"] for d in DEV_TOOL_DECLARATIONS)


def execute_dev_tool_call(
    name: str,
    args: dict[str, Any] | None,
    session: DevAgentSession,
    *,
    on_reload_gui: Callable[[], None] | None = None,
) -> dict[str, Any]:
    """Dispatch a dev_* Gemini tool call cleanly against DevAgentSession."""
    a = dict(args or {})
    a.pop("spoken_transcript", None)
    if name == "dev_list_files":
        return session.list_files(str(a.get("subdir") or ""), str(a.get("pattern") or "*.py"))
    if name == "dev_search_code":
        return session.search_code(str(a.get("query") or ""), str(a.get("subdir") or "server/assistant"))
    if name == "dev_read_file":
        return session.read_file(
            str(a.get("path") or ""),
            start_line=int(a.get("start_line") or 1),
            end_line=int(a.get("end_line") or 250),
        )
    if name == "dev_edit_file":
        return session.edit_file(
            str(a.get("path") or ""),
            str(a.get("target") or ""),
            str(a.get("replacement") or ""),
        )
    if name == "dev_multi_edit":
        return session.multi_edit(
            str(a.get("path") or ""),
            list(a.get("edits") or []),
        )
    if name == "dev_git_status_diff":
        return session.git_status_diff(str(a.get("path") or ""))
    if name == "dev_read_chat_log":
        return session.read_chat_log(int(a.get("lines") or 120))
    if name == "dev_run_tests":
        return session.run_tests(str(a.get("suite") or "voice"))
    if name == "dev_reload_gui":
        return session.reload_gui(on_reload_gui)
    if name == "dev_revert_last_edit":
        return session.revert_last_edit()
    return {"ok": False, "message": f"Unknown dev tool: {name}"}
