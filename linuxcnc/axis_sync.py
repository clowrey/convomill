"""AXIS `USER_COMMAND_FILE` hook to auto-sync 3D preview with ConvoMill panel loads.

When LinuxCNC's AXIS GUI starts with `[DISPLAY] USER_COMMAND_FILE = .../axis_sync.py`,
AXIS executes this script in its own namespace where `user_live_update`, `commands`,
`s` (`linuxcnc.stat`), `running`, `loaded_file`, and `tempdir` exist.

Whenever `web_panel.py` (`LinuxCNCBackend`) opens or translates a ConvoMill `.dp`
or `.ngc` program, it writes `<timestamp_ns>\t<abs_ngc_path>` to the sync file.
`user_live_update()` detects the new token (or an external `s.file` change) and
reloads AXIS's 3D OpenGL backplot preview immediately.
"""
from __future__ import annotations

import os
import sys


def parse_sync_payload(raw: str) -> tuple[str, str] | None:
    """Parse `<token>\\t<abs_path>` sync file content; returns None if malformed."""
    line = (raw or "").strip()
    if not line or "\t" not in line:
        return None
    token, path = line.split("\t", 1)
    token = token.strip()
    path = path.strip()
    if not token or not path:
        return None
    return token, path


def should_sync_stat_file(
    stat_file: str | None,
    loaded_file: str | None,
    last_stat_file: str | None,
    tempdir: str | None = None,
) -> bool:
    """Return True if `s.file` reflects an unopened external program change."""
    if not stat_file:
        return False
    sf = os.path.abspath(stat_file)
    if sf == (os.path.abspath(last_stat_file) if last_stat_file else ""):
        return False
    if loaded_file and sf == os.path.abspath(loaded_file):
        return False
    if tempdir:
        td = os.path.abspath(tempdir)
        if sf.startswith(td + os.sep) or sf == td:
            return False
    return True


def _write_marker(path: str, content: str) -> None:
    try:
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(content)
    except OSError:
        pass


def _install_axis_hook(ns: dict) -> bool:
    """Register the `user_live_update` wrapper inside AXIS's exec namespace."""
    if not all(k in ns for k in ("user_live_update", "commands", "s", "running")):
        return False

    sync_file = ns["os"].environ.get("CONVOMILL_AXIS_SYNC_FILE") or ns["os"].path.join(
        ns["os"].path.expanduser("~"), ".convomill-axis-sync"
    )
    ready_file = sync_file + ".ready"
    loaded_marker = sync_file + ".loaded"
    _write_marker(ready_file, "ready\n")

    prev_live_update = ns["user_live_update"]
    commands = ns["commands"]
    stat_obj = ns["s"]
    running_fn = ns["running"]
    os_mod = ns["os"]
    sys_mod = ns["sys"]

    initial_stat = ""
    try:
        initial_stat = getattr(stat_obj, "file", "") or ns.get("loaded_file") or ""
    except Exception:
        initial_stat = ns.get("loaded_file") or ""

    state = {
        "token": "",
        "last_stat": initial_stat,
        "busy": False,
    }

    def _open_in_axis(path: str, marker_prefix: str) -> None:
        state["busy"] = True
        try:
            try:
                commands.clear_live_plot()
            except Exception:
                pass
            commands.open_file_name(path)
            _write_marker(loaded_marker, f"{marker_prefix}\t{path}\n")
            print(f"[convomill-axis-sync] loaded {path}", file=sys_mod.stderr, flush=True)
        finally:
            state["busy"] = False

    def user_live_update() -> None:  # noqa: F811 - intentional AXIS hook override
        try:
            prev_live_update()
        except Exception as exc:
            print(f"[convomill-axis-sync] prev_live_update error: {exc}", file=sys_mod.stderr)
        if state["busy"]:
            return
        try:
            if running_fn():
                return

            if os_mod.path.isfile(sync_file):
                try:
                    with open(sync_file, "r", encoding="utf-8") as fh:
                        raw = fh.read()
                except OSError:
                    raw = ""
                parsed = parse_sync_payload(raw)
                if parsed is not None:
                    token, path = parsed
                    if token != state["token"] and os_mod.path.isfile(path):
                        state["token"] = token
                        state["last_stat"] = path
                        _open_in_axis(path, token)
                        return

            stat_file = getattr(stat_obj, "file", "") or ""
            cur_loaded = ns.get("loaded_file")
            cur_tempdir = ns.get("tempdir")
            if should_sync_stat_file(stat_file, cur_loaded, state["last_stat"], cur_tempdir):
                abs_stat = os_mod.path.abspath(stat_file)
                if os_mod.path.isfile(abs_stat):
                    state["last_stat"] = abs_stat
                    _open_in_axis(abs_stat, "stat")
        except Exception as exc:
            print(f"[convomill-axis-sync] error: {exc}", file=sys_mod.stderr)

    ns["user_live_update"] = user_live_update
    return True


_install_axis_hook(globals())
