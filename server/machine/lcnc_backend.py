"""LinuxCNC 2.9 and mock machine backends for the classic control front panel.

Talks to a running LinuxCNC instance (convomill-sim, convomill-ethercat, axis,
or gmoccapy) via `linuxcnc.stat`, `linuxcnc.command`, and `linuxcnc.error_channel`,
and reuses the pure-Python ConvoMill translator and toolpath helpers from
`server/programs/dp_model.py` and `translator/dp2ngc.py`.
"""
from __future__ import annotations

import atexit
import dataclasses
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import weakref
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

import folders
DEFAULT_INI = folders.REPO / "linuxcnc/practice-machine/practice-machine.ini"
DEFAULT_PROGRAM_DIR = folders.DEFAULT_PROGRAMS
DEFAULT_TOOL_TABLE = folders.REPO / "linuxcnc/practice-machine/tool.tbl"


from dp_model import (  # noqa: E402
    EVENT_SPECS,
    Segment,
    ToolEntry,
    build_dp_program,
    default_template_blocks,
    format_dp_block,
    read_tool_table,
    validate_dp_program,
)
from gcode_preview import load_program_segments, parse_dp_sidecar_args, parse_gcode_segments  # noqa: E402
import settings  # noqa: E402
from ini_file import ini_is_mm, ini_path_value, ini_value, loops_back, missing_subs  # noqa: E402
from sim_timing import max_linear_ips, segment_speeds  # noqa: E402
from dp_to_gcode import Options, translate  # noqa: E402
from dp_to_gcode.executor import Executor as _DpExecutor  # noqa: E402
from dp_to_gcode.parser import parse as _parse_dp  # noqa: E402

def _sync_running_lcnc_home() -> None:
    """Match HOME to a running LinuxCNC instance's .tool.mmap dir if needed."""
    cur_home = os.environ.get("HOME", "")
    if cur_home and os.path.exists(os.path.join(cur_home, ".tool.mmap")):
        return
    try:
        for pid in os.listdir("/proc"):
            if not pid.isdigit():
                continue
            comm_p = f"/proc/{pid}/comm"
            try:
                comm = Path(comm_p).read_text(errors="ignore").strip()
            except OSError:
                continue
            if comm not in ("io", "milltask", "linuxcncsvr"):
                continue
            try:
                env_bytes = Path(f"/proc/{pid}/environ").read_bytes()
            except OSError:
                continue
            for item in env_bytes.split(b"\x00"):
                if item.startswith(b"HOME="):
                    cand = item[5:].decode("utf-8", "ignore")
                    if cand and os.path.exists(os.path.join(cand, ".tool.mmap")):
                        os.environ["HOME"] = cand
                        return
    except OSError:
        pass


if "--demo" not in sys.argv:      # a demo keeps its own settings, also while a LinuxCNC runs on this computer
    _sync_running_lcnc_home()

try:
    import linuxcnc as _lcnc
except ImportError:  # pragma: no cover - allow MockBackend outside LinuxCNC env
    _lcnc = None


TASK_MODE_NAMES = {
    1: "MANUAL",
    2: "AUTO",
    3: "MDI",
}

INTERP_STATE_NAMES = {
    1: "IDLE",
    2: "READING",
    3: "PAUSED",
    4: "WAITING",
}

_DP_BLOCK_RE = re.compile(
    r"^\s*(?:/\s*)?(?:N\s*(?:\d+(?:\.\d*)?|\.\d+)\s*)?\(\s*[0-9CESPRTGMX]\s*/?\s*\)",
    re.IGNORECASE,
)
_WCS_COMMANDS = ("G54", "G55", "G56", "G57", "G58", "G59", "G59.1", "G59.2", "G59.3")


@dataclass
class MachineState:
    estop: bool = True
    machine_on: bool = False
    homed: tuple[bool, bool, bool] = (False, False, False)
    all_homed: bool = False
    pos_work: tuple[float, float, float] = (0.0, 0.0, 0.0)
    pos_mach: tuple[float, float, float] = (0.0, 0.0, 0.0)
    dtg: tuple[float, float, float] = (0.0, 0.0, 0.0)
    feed_rate: float = 0.0
    feed_override: int = 100
    spindle_override: int = 100
    rapid_override: int = 100
    spindle_rpm: float = 0.0
    spindle_dir: str = "STOP"
    spindle_brake: str = "AUTO"
    spindle_selector: str = "AUTO"
    coolant_flood: bool = False
    coolant_mist: bool = False
    coolant_selector: str = "AUTO"
    task_mode: str = "MANUAL"
    interp_state: str = "IDLE"
    paused: bool = False
    exec_line: int = 0
    program_file: str = ""
    tool_in_spindle: int = 0
    tool_change: bool = False
    tool_change_number: int = 0
    g5x_index: int = 1
    g5x_offset: tuple[float, float, float] = (0.0, 0.0, 0.0)
    tool_offset: tuple[float, float, float] = (0.0, 0.0, 0.0)
    overtravel: str = ""
    optional_stop: bool = False
    block_delete: bool = False
    active_gcodes: tuple[int, ...] = ()
    errors: list[str] = field(default_factory=list)
    backend_name: str = "mock"
    connected: bool = False
    servo_per_s: int = 1000
    program_units: str = "inch"
    raw_exec_line: int = 0
    motion_line: int = 0            # the line of the move that runs, where LinuxCNC can only mean the program's own: it calls no subroutine
    probe_on: bool = False          # motion.probe-input
    g92_offset: tuple[float, float, float] = (0.0, 0.0, 0.0)        # a shift on top of every work offset (shift_z)


_G_UNIT_COMMENT_RE = re.compile(r"\([^)]*\)|;[^\n]*")
_G_UNIT_TOKEN_RE = re.compile(r"\bG0*(20|21)\b", re.IGNORECASE)


@lru_cache(maxsize=2)            # (asked again for the same text; a long one takes a while)
def _infer_gcode_units(gcode: str) -> str | None:
    """Return 'mm' or 'inch' from the last modal G20/G21 token outside comments."""
    if not gcode:
        return None
    stripped = _G_UNIT_COMMENT_RE.sub(" ", gcode)
    matches = _G_UNIT_TOKEN_RE.findall(stripped)
    if not matches:
        return None
    return "mm" if matches[-1] == "21" else "inch"


@lru_cache(maxsize=2)
def _infer_initial_gcode_units(gcode: str) -> str | None:
    """Return 'mm' or 'inch' from the first modal G20/G21 token outside comments."""
    if not gcode:
        return None
    stripped = _G_UNIT_COMMENT_RE.sub(" ", gcode)
    m = _G_UNIT_TOKEN_RE.search(stripped)
    if not m:
        return None
    return "mm" if m.group(1) == "21" else "inch"


def is_subroutine(path: str) -> bool:
    """One of the files that conversational programs call (linuxcnc/subroutines), wherever this machine has them"""
    name = os.path.basename(path or "")
    return name.startswith("dp_") and (folders.SUBROUTINES / name).is_file()


def is_splash(path: str) -> bool:
    """The picture that LinuxCNC's screen Axis opens with is a program too, in mm: nobody has opened that"""
    return os.path.realpath(path or "").endswith("/axis/images/axis.ngc")


def resolve_main_exec_line(
    raw_line: int,
    *,
    call_level: int,
    ngc_line_count: int,
    last_main_line: int,
    sub_call_lines: list[int],
) -> tuple[int, int]:
    """Keep AUTO execution line pinned on the main program's O-word call while inside linuxcnc/subroutines/dp_*.ngc."""
    if call_level <= 0 and (ngc_line_count <= 0 or 0 <= raw_line <= ngc_line_count):
        if raw_line > 0:
            return raw_line, raw_line
        return raw_line, last_main_line

    # Inside subroutine file (e.g. linuxcnc/subroutines/dp_frame.ngc line 318): stay on the calling O-word line
    if last_main_line in sub_call_lines:
        return last_main_line, last_main_line
    for cl in sub_call_lines:
        if last_main_line < cl:                 # the first call after the last main line, however far on
            return cl, cl
    if last_main_line > 0:
        return last_main_line, last_main_line
    if sub_call_lines:
        return sub_call_lines[0], sub_call_lines[0]
    return raw_line, last_main_line


class BaseBackend:
    """Common interface shared by LinuxCNCBackend and MockBackend."""

    probing = False                 # a touch probe cycle runs (server/measuring/touch_probe.py): between its moves the machine is not free either

    def __init__(self, ini_path: str | os.PathLike | None = None,
                 program_dir: str | os.PathLike | None = None):
        self._lock = threading.RLock()
        self._stat_lock = threading.RLock()
        self._err_lock = threading.Lock()
        self.ini_path = Path(ini_path) if ini_path else DEFAULT_INI
        self._explicit_program_dir = Path(program_dir) if program_dir else None
        self._explicit_tool_table_path: Path | None = None
        self._sync_lock = threading.Lock()
        self._load_gen: int = 0
        self._ini_cache: tuple[str, int, dict[tuple[str, str], Path | None]] | None = None
        self._ini_metric_cache: tuple[str, int, bool] | None = None
        self._tool_tbl_cache: tuple[str, int, list[ToolEntry]] | None = None
        self.work_dir = Path(tempfile.mkdtemp(prefix="dppanel-"))
        self._local_errors: list[str] = []
        self._program_title: str = ""
        self._source_text: str = ""
        self._source_lines: list[str] = []
        self._is_dp_source: bool = False
        self._gcode_text: str = ""
        self._ngc_path: str = ""
        self._ngc_line_count: int = 0
        self._ngc_sub_call_lines: list[int] = []
        self._last_main_exec_line: int = 0
        self._segments: list[Segment] = []
        self._dp_source_map: dict[int, int] = {}
        # goes up with every program; from the time on, so that a page from before a restart never finds its number again
        self._program_version: int = int(time.time() * 1000)
        self._program_units_hint: str | None = None
        self._program_initial_units_hint: str | None = None
        self._loaded_extra_offsets: dict[int, tuple[float, float, float]] | None = None
        self._cat_meta_cache: dict[str, tuple[int, int, int, str, bool]] = {}
        self.last_status_note: str = ""

    tool_change_waits = True      # False: the machine's HAL answers a tool change by itself, at once
    _axis_waits = ""              # a program that Axis was not given, as some of its tools are not in the tool table (axis_again())
    axis_opens = False            # True: LinuxCNC's screen Axis is still opening the program that was loaded here
    tool_change_here = True       # False: somebody else's window asks for the tool, and only that one can say that it is in

    @property
    def program_dir(self) -> Path:
        if self._explicit_program_dir is not None:
            return self._explicit_program_dir
        cfg_dir = self._read_ini_path_option("DISPLAY", "PROGRAM_PREFIX")
        if cfg_dir:      # also when it is not there: an empty list is right, somebody else's programs in its place are not
            return cfg_dir if cfg_dir.resolve() != folders.PROGRAMS else DEFAULT_PROGRAM_DIR
        return DEFAULT_PROGRAM_DIR

    @property
    def tool_table_path(self) -> Path:
        if self._explicit_tool_table_path is not None:
            return self._explicit_tool_table_path
        cfg_tbl = self._read_ini_path_option("EMCIO", "TOOL_TABLE")
        if cfg_tbl is not None:
            return cfg_tbl
        return DEFAULT_TOOL_TABLE

    @property
    def ini_is_metric(self) -> bool:
        if not self.ini_path or not self.ini_path.is_file():
            return False
        try:
            mtime_ns = self.ini_path.stat().st_mtime_ns
        except OSError:
            return False
        key_p = str(self.ini_path)
        cached = getattr(self, "_ini_metric_cache", None)
        if cached is not None and cached[0] == key_p and cached[1] == mtime_ns:
            return cached[2]
        res = ini_is_mm(self.ini_path)
        self._ini_metric_cache = (key_p, mtime_ns, res)
        return res

    def _read_ini_path_option(self, section: str, option: str) -> Path | None:
        if not self.ini_path or not self.ini_path.is_file():
            return None
        try:
            mtime_ns = self.ini_path.stat().st_mtime_ns
        except OSError:
            return None
        key = (section, option)
        cache_key = (str(self.ini_path), mtime_ns)
        if self._ini_cache is not None and self._ini_cache[0] == cache_key[0] and self._ini_cache[1] == cache_key[1]:
            if key in self._ini_cache[2]:
                return self._ini_cache[2][key]
            opts = self._ini_cache[2]
        else:
            opts = {}
            self._ini_cache = (cache_key[0], cache_key[1], opts)
        p = ini_path_value(self.ini_path, section, option)
        opts[key] = p
        return p

    def _record_error(self, msg: str) -> None:
        msg = (msg or "").strip()
        if not msg:
            return
        with self._err_lock:
            # how many were ever recorded: the web console reads it to find the new ones
            self._error_total = getattr(self, "_error_total", 0) + 1
            self._local_errors.append(msg)
            if len(self._local_errors) > 40:
                self._local_errors = self._local_errors[-40:]

    def _recent_errors(self, n: int = 8) -> list[str]:
        with self._err_lock:
            return list(self._local_errors[-n:])

    def clear_errors(self) -> None:
        with self._err_lock:
            self._local_errors.clear()

    def confirm_tool_change(self) -> bool:
        """Confirm a pending manual tool change (M06) via CYCLE START."""
        return False

    # The next start can run the rest of the program only: from this line, with this text (the same
    # program with everything before it left blank, see server/tools/tool_lengths.py).
    run_from = 0
    _rest: tuple[int, str] | None = None
    _rest_file: tuple[str, str] = ("", "")       # where that text was last written
    ask_tools = False           # the stand-in machine stops at tool changes too

    def start_at(self, line: int, text: str) -> None:
        with self._lock:
            self._rest = (int(line), text) if line else None

    def tool_in(self, tool: int, row: int) -> tuple[bool, str]:
        """This tool was put in by hand, while nothing runs: say so, with the length in this row of the
        table in effect (0: none)."""
        return False, "Not available"

    def axis_again(self) -> None:
        """Before a start: a program that LinuxCNC's screen Axis was not given is given to it now"""

    def shift_z(self, z: float) -> tuple[bool, str]:
        """From now on everything is this much higher than the zeros say (machine units), whatever the work offset and the tool's
        length; 0: as they say. In effect, and seen in the machine's own numbers, when this returns (server/machine/air_run.py)."""
        return False, "Not available"

    def set_tool_length(self, row: int, at: float) -> tuple[bool, str]:
        """Give this row of the table the length that makes the present place read Z = at (machine units)."""
        return False, "Not available"

    def set_table_length(self, row: int, z: float) -> tuple[bool, str]:
        """Write this length into this row of the table (machine units), and have it in effect."""
        return False, "Not available"

    def set_optional_stop(self, on: bool) -> bool:
        """Toggle M01 optional stop."""
        return False

    def set_block_delete(self, on: bool) -> bool:
        """Toggle optional block skip ('/')."""
        return False

    def set_rapid_override(self, pct: int) -> bool:
        """Set rapid override percentage (0..100)."""
        return False

    def reload_tool_table(self) -> tuple[bool, str]:
        """Reload the tool table into the active CNC motion controller."""
        with self._lock:
            self._tool_tbl_cache = None
        return True, "Tool table reloaded"

    def _cleanup_work_dir(self) -> None:
        wd = getattr(self, "work_dir", None)
        if isinstance(wd, Path) and wd.is_dir() and wd.name.startswith("dppanel-"):
            try:
                shutil.rmtree(wd, ignore_errors=True)
            except Exception:
                pass

    def close(self) -> None:
        """Release any backend resources (e.g., userspace HAL components)."""
        self._cleanup_work_dir()
        return None

    def list_catalog(self) -> list[Path]:
        dirs = [self.program_dir]
        if self._explicit_program_dir is None:
            vp = settings.voice() / "programs"
            try:
                if vp.is_dir() and vp.resolve() != self.program_dir.resolve():
                    dirs.append(vp)
            except OSError:
                pass
        # one name in both folders: the newer file (the assistant writes to the second folder)
        found: dict[str, Path] = {}
        for d in dirs:
            if not d.is_dir():
                continue
            for p in d.iterdir():
                if p.is_file() and p.suffix.lower() in (".dp", ".ngc", ".nc", ".tap"):
                    old = found.get(p.name.lower())
                    if old is None or (old.parent != d and p.stat().st_mtime > old.stat().st_mtime):
                        found[p.name.lower()] = p
        return sorted(found.values(), key=lambda p: (0 if p.suffix.lower() == ".dp" else 1, p.name.lower()))

    def read_tool_table(self) -> list[ToolEntry]:
        tbl = self.tool_table_path
        try:
            st = tbl.stat()
            cache_key = (str(tbl), st.st_mtime_ns, st.st_size, st.st_ino)
        except OSError:
            return read_tool_table(tbl)
        with self._lock:
            cached = self._tool_tbl_cache
            if cached is not None and cached[0] == cache_key:
                return cached[1]
        entries = read_tool_table(tbl)
        with self._lock:
            self._tool_tbl_cache = (cache_key, entries)
        return entries

    def tool_diameter(self, tool_num: int) -> float:
        if tool_num <= 0:
            return 0.0
        for e in self.read_tool_table():
            if int(e.tool) == int(tool_num):
                return max(0.0, float(e.diameter))
        return 0.0

    def _tool_diameter_map(self) -> dict[int, float]:
        """{tool: its width in inches}, as the moves are, also on a machine whose table is in mm"""
        out: dict[int, float] = {}
        k = 25.4 if self.ini_is_metric else 1.0
        for e in self.read_tool_table():
            if int(e.tool) > 0 and float(e.diameter) > 0.0:
                out[int(e.tool)] = float(e.diameter) / k
        return out

    def program_lines_slice(self, start: int, count: int) -> tuple[list[str], int, int]:
        with self._lock:
            total = len(self._source_lines)
            ver = int(self._program_version)
            s = max(0, int(start))
            if total <= 0 or count <= 0 or s >= total:
                return [], total, ver
            return list(self._source_lines[s:s + int(count)]), total, ver

    def program_version(self) -> int:
        with self._lock:
            return self._program_version

    def program_units_hint(self) -> str | None:
        return self._program_units_hint

    def program_initial_units_hint(self) -> str | None:
        return self._program_initial_units_hint

    def program_extra_offsets(self) -> dict[int, tuple[float, float, float]] | None:
        with self._lock:
            return dict(self._loaded_extra_offsets) if self._loaded_extra_offsets else None

    def catalog_entry_meta(self, p: Path) -> tuple[int, str, bool]:
        """Return cached (size_bytes, units, has_extra_offsets) keyed by file & .args mtime_ns."""
        try:
            st_f = p.stat()
            f_mtime = int(st_f.st_mtime_ns)
            f_size = int(st_f.st_size)
        except OSError:
            return 0, "inch", False
        args_p = p.with_suffix(".args")
        try:
            a_mtime = int(args_p.stat().st_mtime_ns)
        except OSError:
            a_mtime = -1
        key = str(p)
        with self._lock:
            cached = self._cat_meta_cache.get(key)
        if cached is not None and cached[0] == f_mtime and cached[1] == a_mtime and cached[2] == f_size:
            return cached[2], cached[3], cached[4]
        u, eo = self._resolve_file_translate_args(p)
        has_eo = bool(eo)
        with self._lock:
            if len(self._cat_meta_cache) > 512:
                self._cat_meta_cache.clear()
            self._cat_meta_cache[key] = (f_mtime, a_mtime, f_size, u, has_eo)
        return f_size, u, has_eo

    _info_of = None                   # what program_info() last copied, and the copies
    _info_copy: tuple = ()

    def program_info(self) -> dict:
        with self._lock:
            # asked for with every state: a program of hundreds of thousands of moves is not copied each time, only when it is another one
            own = (self._source_lines, self._segments, self._dp_source_map)
            if self._info_of is None or any(a is not b for a, b in zip(own, self._info_of)) or [len(q) for q in own] != [len(q) for q in self._info_copy]:
                self._info_of, self._info_copy = own, (list(own[0]), list(own[1]), dict(own[2]))
            return {
                "title": self._program_title,
                "is_dp": self._is_dp_source,
                "lines": self._info_copy[0],
                "source_text": self._source_text,
                "gcode": self._gcode_text,
                "ngc_path": self._ngc_path,
                "segments": self._info_copy[1],
                "source_map": self._info_copy[2],
                "version": self._program_version,
                "extra_offsets": dict(self._loaded_extra_offsets) if self._loaded_extra_offsets else None,
            }

    def _resolve_file_translate_args(self, p: Path) -> tuple[str, dict[int, tuple[float, float, float]]]:
        """Resolve `--units` and `--offset` sidecar `.args` / filename convention."""
        arg_units, extra = parse_dp_sidecar_args(p)
        eff_units = arg_units or ("mm" if "metric" in p.name.lower() else "inch")
        return eff_units, extra

    def find_cad_sidecar_for_title(self, title: str) -> dict | None:
        """Look up companion `.cad.json` for a loaded program title/stem."""
        stem = Path(str(title or "").strip()).stem.lower()
        if not stem:
            return None
        for p in self.list_catalog():
            if p.stem.lower() == stem:
                sc = load_cad_sidecar(p)
                if sc is not None:
                    return sc
        return None

    def preview_program_file(self, path: str | os.PathLike) -> dict:
        """Read-only toolpath preview of a Catalog `.dp` or `.ngc` file without loading to CNC."""
        p = Path(path)
        cad_data = load_cad_sidecar(p)
        if not p.is_file():
            return {
                "ok": False,
                "name": p.name,
                "gcode": "",
                "segments": [],
                "units": "inch",
                "error": f"File not found: {p.name}",
                "cad": cad_data,
            }
        try:
            txt = p.read_text(encoding="utf-8", errors="replace")
        except OSError as exc:
            return {
                "ok": False,
                "name": p.name,
                "gcode": "",
                "segments": [],
                "units": "inch",
                "error": f"Read error: {exc}",
                "cad": cad_data,
            }
        units, extra = self._resolve_file_translate_args(p)
        td_map = self._tool_diameter_map()
        is_dp = p.suffix.lower() == ".dp" or _looks_like_dp(txt)
        if is_dp:
            res = preview_dp_text(
                txt,
                name=p.name,
                units=units,
                extra_offsets=extra or None,
                tool_diameters=td_map,
            )
            return {
                "ok": bool(res.get("ok")),
                "name": p.name,
                "gcode": str(res.get("gcode") or ""),
                "segments": list(res.get("segments") or []),
                "units": str(res.get("units") or units),
                "error": str(res.get("error") or ""),
                "cad": cad_data,
                "source_map": res.get("source_map") or {},
            }
        try:
            segs = parse_gcode_segments(txt, tool_diameters=td_map)
        except Exception as exc:
            return {
                "ok": False,
                "name": p.name,
                "gcode": "",
                "segments": [],
                "units": units,
                "error": str(exc),
                "cad": cad_data,
            }
        eff_units = _infer_gcode_units(txt) or units
        return {
            "ok": True,
            "name": p.name,
            "gcode": txt,
            "segments": segs,
            "units": eff_units,
            "error": "",
            "cad": cad_data,
        }

    def _lost_subs(self, gcode: str) -> str:
        """Why this program would stop at its first cut, the spindle turning: LinuxCNC doesn't find our subroutines. "" when it does."""
        return ""

    _ahead: tuple | None = None         # (G-code, tool diameters, what _read_gcode() found): see read_ahead()

    def read_ahead(self, text: str) -> None:
        """Read G-code that is loaded next, before anybody has to wait for it: seconds for a long one, and _prepare_program() then
        has its moves and lines. What is loaded in the end counts: moves of another text, or with other tools, are not used."""
        tools = self._tool_diameter_map()
        got = self._read_gcode(text, tools)
        _infer_gcode_units(text)
        _infer_initial_gcode_units(text)
        self._ahead = (text, tools, got)

    @staticmethod
    def _read_gcode(text: str, tools: dict[int, float]) -> tuple[list[Segment], list[str], list[int], list[str]]:
        """(moves, lines, the numbers of those that call a subroutine, the lines that are not empty)"""
        try:
            segs = parse_gcode_segments(text, tool_diameters=tools)
        except Exception:
            segs = []
        lines = [ln.rstrip() for ln in text.splitlines()]
        calls = [idx for idx, ln in enumerate(lines, 1) if "<" in ln and re.search(r"\bo<[^>]+>\s*call\b", ln, re.I)]
        return segs, lines, calls, [ln for ln in lines if ln]

    def _gcode_read(self, text: str) -> tuple[list[Segment], list[str], list[int], list[str]]:
        tools = self._tool_diameter_map()
        ahead, self._ahead = self._ahead, None
        if ahead is not None and ahead[1] == tools and ahead[0] == text:
            return ahead[2]
        return self._read_gcode(text, tools)

    def _prepare_program(
        self,
        text: str,
        name: str = "COM1.DP",
        *,
        units: str = "inch",
        extra_offsets: dict[int, tuple[float, float, float]] | None = None,
        expected_gen: int | None = None,
    ) -> tuple[bool, str, str, list[Segment], list[str], str]:
        """Validate/translate `.dp` or accept `.ngc`; returns (ok, ngc_path, msg, segs, disp_lines, gcode)."""
        clean_name = Path(name or "COM1.DP").name
        is_dp = clean_name.lower().endswith(".dp") or _looks_like_dp(text)
        raw_lines = text.splitlines() if is_dp else []
        src_lines: list[str] = []
        raw_to_disp: dict[int, int] = {}
        for raw_idx, ln in enumerate(raw_lines, start=1):
            if ln.strip():
                src_lines.append(ln.rstrip())
                raw_to_disp[raw_idx] = len(src_lines)

        if is_dp:
            try:
                if extra_offsets:
                    res = translate(
                        text,
                        Options(units=units, name=clean_name, extra_offsets=extra_offsets),
                    )
                else:
                    res = validate_dp_program(text, units=units, name=clean_name)
            except Exception as exc:
                err_txt = f"Translation error: {exc}"
                self._record_error(err_txt)
                return False, "", err_txt, [], raw_lines, ""
            if not res.ok:
                err_txt = "; ".join(str(e) for e in res.errors) or "translation error"
                self._record_error(err_txt)
                return False, "", err_txt, [], raw_lines, ""
            gcode = res.gcode
            lost = self._lost_subs(gcode)
            if lost:
                self._record_error(lost)
                return False, "", lost, [], raw_lines, ""
            try:
                segs = parse_gcode_segments(gcode, tool_diameters=self._tool_diameter_map())
            except Exception:
                segs = []
            ngc_lines = gcode.splitlines()
            sub_call_lns = [
                idx for idx, ln in enumerate(ngc_lines, 1)
                if re.search(r"\bo<[^>]+>\s*call\b", ln, re.I)
            ]
            stem = Path(clean_name).stem or "program"
            dp_path = self.work_dir / f"{stem}.dp"
            ngc_path = self.work_dir / f"{stem}.ngc"
            raw_smap = getattr(res, "source_map", None)
            smap: dict[int, int] = {}
            if isinstance(raw_smap, dict):
                for k, v in raw_smap.items():
                    if k and v:
                        smap[int(k)] = raw_to_disp.get(int(v), int(v))
            elif isinstance(raw_smap, list):
                for i, ref in enumerate(raw_smap):
                    ln_num = getattr(ref, "line", None) if ref is not None else None
                    if ln_num:
                        smap[i + 1] = raw_to_disp.get(int(ln_num), int(ln_num))
            with self._lock:
                if expected_gen is not None and self._load_gen != expected_gen:
                    return False, "", "Superseded by newer program load", [], src_lines, ""
                dp_path.write_text(text if text.endswith("\n") else text + "\n", encoding="utf-8")
                ngc_path.write_text(gcode, encoding="utf-8")
                self._dp_source_map = smap
                self._is_dp_source = True
                self._program_title = clean_name
                self._source_text = text
                self._source_lines = src_lines
                self._gcode_text = gcode
                self._ngc_path = str(ngc_path)
                self._ngc_line_count = len(ngc_lines)
                self._ngc_sub_call_lines = sub_call_lns
                self._last_main_exec_line = 0
                self._segments = segs
                self._program_units_hint = _infer_gcode_units(gcode)
                self._program_initial_units_hint = _infer_initial_gcode_units(gcode)
                self._loaded_extra_offsets = dict(extra_offsets) if extra_offsets else None
                self._program_version += 1
            return True, str(ngc_path), f"Translated {len(src_lines)} blocks -> {ngc_path.name}", segs, src_lines, gcode

        # Native G-code
        stem = Path(clean_name).stem or "program"
        ngc_path = self.work_dir / f"{stem}.ngc"
        segs, ngc_lines, sub_call_lns, src_lines = self._gcode_read(text)
        with self._lock:
            if expected_gen is not None and self._load_gen != expected_gen:
                return False, "", "Superseded by newer program load", [], src_lines, ""
            ngc_path.write_text(text if text.endswith("\n") else text + "\n", encoding="utf-8")
            self._dp_source_map = {}
            self._is_dp_source = False
            self._program_title = clean_name
            self._source_text = text
            self._source_lines = ngc_lines
            self._gcode_text = text
            self._ngc_path = str(ngc_path)
            self._ngc_line_count = len(ngc_lines)
            self._ngc_sub_call_lines = sub_call_lns
            self._last_main_exec_line = 0
            self._segments = segs
            self._program_units_hint = _infer_gcode_units(text)
            self._program_initial_units_hint = _infer_initial_gcode_units(text)
            self._loaded_extra_offsets = None
            self._program_version += 1
        return True, str(ngc_path), f"Loaded {len(src_lines)} G-code lines", segs, src_lines, text


def preview_dp_text(
    text: str,
    name: str = "PREVIEW.DP",
    *,
    units: str = "inch",
    extra_offsets: dict[int, tuple[float, float, float]] | None = None,
    tool_diameters: dict[int, float] | None = None,
) -> dict:
    """Pure `.dp` -> NGC/segments/source_map preview without mutating backend state or disk."""
    clean_name = Path(name or "PREVIEW.DP").name
    raw_lines = (text or "").splitlines()
    src_lines: list[str] = []
    raw_to_disp: dict[int, int] = {}
    for raw_idx, ln in enumerate(raw_lines, start=1):
        if ln.strip():
            src_lines.append(ln.rstrip())
            raw_to_disp[raw_idx] = len(src_lines)
    try:
        if extra_offsets:
            res = translate(
                text,
                Options(units=units, name=clean_name, extra_offsets=extra_offsets),
            )
        else:
            res = validate_dp_program(text, units=units, name=clean_name)
    except Exception as exc:
        return {
            "ok": False,
            "gcode": "",
            "segments": [],
            "source_map": {},
            "lines": src_lines,
            "units": units,
            "error": str(exc),
        }
    if not res.ok:
        err_txt = "; ".join(str(e) for e in res.errors) or "translation error"
        return {
            "ok": False,
            "gcode": "",
            "segments": [],
            "source_map": {},
            "lines": src_lines,
            "units": units,
            "error": err_txt,
        }
    gcode = res.gcode
    try:
        segs = parse_gcode_segments(gcode, tool_diameters=tool_diameters)
    except Exception:
        segs = []
    raw_smap = getattr(res, "source_map", None)
    smap: dict[int, int] = {}
    if isinstance(raw_smap, dict):
        for k, v in raw_smap.items():
            if k and v:
                smap[int(k)] = raw_to_disp.get(int(v), int(v))
    elif isinstance(raw_smap, list):
        for i, ref in enumerate(raw_smap):
            ln_num = getattr(ref, "line", None) if ref is not None else None
            if ln_num:
                smap[i + 1] = raw_to_disp.get(int(ln_num), int(ln_num))
    return {
        "ok": True,
        "gcode": gcode,
        "segments": segs,
        "source_map": smap,
        "lines": src_lines,
        "units": _infer_gcode_units(gcode) or units,
        "error": "",
    }


def cad_sidecar_path(program_path: str | os.PathLike) -> Path:
    """Return companion `<STEM>.cad.json` path next to a `.dp`/`.ngc` Catalog file."""
    p = Path(program_path)
    return p.with_name(f"{p.stem}.cad.json")


def note_request(program_path: str | os.PathLike, request: dict | None) -> None:
    """Keep the words a program was asked for with ("made_from" in its .cad.json): {kind: words|picture, text, chat}.
    What is asked for later in the same chat changes that part, so the first request stays."""
    if not isinstance(request, dict) or request.get("kind") not in ("words", "picture"):
        return
    side = cad_sidecar_path(program_path)
    try:
        raw = json.loads(side.read_text(encoding="utf-8")) if side.is_file() else {"schema_version": 1, "name": Path(program_path).stem}
        old = raw.get("made_from")
        if isinstance(old, dict) and old.get("chat") and old.get("chat") == request.get("chat"):
            return
        raw["made_from"] = {"kind": request["kind"], "text": str(request.get("text") or "")[:2000], "chat": str(request.get("chat") or "")}
        tmp = side.with_name(side.name + ".tmp")
        tmp.write_text(json.dumps(raw, indent=2) + "\n", encoding="utf-8")
        os.replace(tmp, side)
    except (OSError, ValueError, AttributeError):
        pass                    # only the list's colour is lost


def save_cad_sidecar(program_path: str | os.PathLike, data: dict, *, another_part: bool = False) -> Path | None:
    """Atomically write companion `.cad.json` (stock, material, Build123D wireframe, PartSpec)."""
    if not isinstance(data, dict):
        return None
    target = cad_sidecar_path(program_path)
    payload = {
        "schema_version": 1,
        "name": str(data.get("name") or Path(program_path).stem),
        "full_name": str(data.get("full_name") or ""),
        "material": str(data.get("material") or "").strip().lower(),
        "units": "mm" if str(data.get("units") or "inch").strip().lower() == "mm" else "inch",
        "origin": str(data.get("origin") or "corner").strip().lower(),
        "stock": data.get("stock"),
        "stock_bbox": data.get("stock_bbox"),
        "edges": list(data.get("edges") or ()),
        "part_spec": data.get("part_spec"),
        "script": str(data.get("script") or ""),
        "step_path": str(data.get("step_path") or ""),
        "stl_path": str(data.get("stl_path") or ""),
        "build123d_executed": bool(data.get("build123d_executed", False)),
        **({"made_text": str(data["made_text"])} if data.get("made_text") else {}),
    }
    try:      # the operator's own part script (the web console's PART page) outlives a new model
        old = json.loads(target.read_text(encoding="utf-8")) if target.is_file() else {}
        if not another_part or old.get("script") == payload["script"]:
            payload.update({k: old[k] for k in ("part_script", "part_setup", "part_cam", "part_step", "part_dxf") if k in old})
        elif old.get("part_script"):      # program and model were made anew together: that script is of the part before
            payload["part_script_before"] = old["part_script"]
        if isinstance(old.get("made_from"), dict):
            payload["made_from"] = old["made_from"]
    except (OSError, ValueError, TypeError):
        pass
    tmp_path: Path | None = None
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        fd, raw_tmp = tempfile.mkstemp(
            dir=str(target.parent),
            prefix=f".{target.stem}_",
            suffix=".cad.tmp",
        )
        tmp_path = Path(raw_tmp)
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, indent=2)
            fh.write("\n")
        os.replace(tmp_path, target)
        return target
    except OSError:
        if tmp_path is not None and tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass
        return None


def load_cad_sidecar(program_path: str | os.PathLike) -> dict | None:
    """Load companion `.cad.json` next to `program_path`, or None if missing/invalid."""
    p = Path(program_path)
    cand = cad_sidecar_path(p)
    if not cand.is_file() and p.parent.is_dir():
        want = f"{p.stem.lower()}.cad.json"
        try:
            for child in p.parent.iterdir():
                if child.is_file() and child.name.lower() == want:
                    cand = child
                    break
        except OSError:
            return None
    if not cand.is_file():
        return None
    try:
        raw = json.loads(cand.read_text(encoding="utf-8", errors="replace"))
    except Exception:
        return None
    if not isinstance(raw, dict):
        return None
    edges = raw.get("edges")
    stock_bbox = raw.get("stock_bbox")
    if not isinstance(edges, list) and not isinstance(stock_bbox, (dict, list, tuple)):
        return None
    return {
        "schema_version": int(raw.get("schema_version") or 1),
        "name": str(raw.get("name") or p.stem),
        "full_name": str(raw.get("full_name") or ""),
        "material": str(raw.get("material") or "").strip().lower(),
        "units": "mm" if str(raw.get("units") or "inch").strip().lower() == "mm" else "inch",
        "origin": str(raw.get("origin") or "corner").strip().lower(),
        "stock": raw.get("stock") if isinstance(raw.get("stock"), dict) else None,
        "stock_bbox": stock_bbox,
        "edges": list(edges) if isinstance(edges, list) else [],
        "part_spec": raw.get("part_spec") if isinstance(raw.get("part_spec"), dict) else None,
        "script": str(raw.get("script") or ""),
        "step_path": str(raw.get("step_path") or ""),
        "stl_path": str(raw.get("stl_path") or ""),
        "build123d_executed": bool(raw.get("build123d_executed", False)),
        "sidecar_path": str(cand),
    }


def _looks_like_dp(text: str) -> bool:
    saw_header = False
    for raw in text.splitlines():
        s = raw.strip()
        if not s:
            continue
        if s == "%":
            if not saw_header:
                continue
            return False
        if _DP_BLOCK_RE.match(s):
            return True
        if not saw_header and s.startswith("(") and s.endswith((")", ")$", ")#")):
            saw_header = True
            continue
        if re.match(r"^O\d+(?:\b|\s|\(|$)", s, re.IGNORECASE):
            continue
        if s.upper().startswith(("G", "M", "O", ";")):
            return False
    return False


def _prepend_dp_mdi_modal(out: list[str], *, is_dp_non_e: bool, is_eia_motion: bool) -> list[str]:
    """Ensure G90/G17 (and G91.1 for arcs / dp_* subroutines) precedes translated MDI motion."""
    if not out or not (is_dp_non_e or is_eia_motion):
        return out
    first_u = out[0].upper()
    has_arc_or_sub = any(
        re.search(r"\bG0*[23]\b", ln.upper()) or re.match(r"^O<DP_", ln.upper())
        for ln in out
    )
    if re.match(r"^G0*1[789]\b", first_u) and not re.search(r"\bG0*9[01](?!\.)", first_u):
        out.insert(0, "G90 G91.1" if has_arc_or_sub else "G90")
    elif not re.match(r"^(?:G0*(?:90|91|1[789]))\b", first_u):
        out.insert(0, "G90 G17 G91.1" if has_arc_or_sub else "G90 G17")
    elif has_arc_or_sub and not re.search(r"\bG0*91\.1\b", first_u):
        out.insert(0, "G91.1")
    return out


def _filter_dp_mdi_lines(res_gcode: str, raw_blk: str) -> list[str]:
    """Strip translator boilerplate preamble/units/end from single-block MDI translations."""
    upper_blk = raw_blk.upper()
    explicit_units = bool(
        re.search(r"\(\s*S\s*/?\s*\)[^$#]*P0*[01](?!\d)", upper_blk)
        or re.search(r"\(\s*E\s*/?\s*\)[^$#]*G0*(?:20|21|70|71)(?!\d)", upper_blk)
    )
    out: list[str] = []
    skipped_boilerplate_unit = False
    for raw in res_gcode.splitlines():
        s = raw.strip()
        if not s or s.startswith("("):
            continue
        u = s.upper()
        if u in ("M2", "M30", "%"):
            continue
        if u == "G17 G40 G49 G80 G90 G91.1 G94":
            continue
        if not explicit_units and not skipped_boilerplate_unit and u in ("G20", "G21"):
            skipped_boilerplate_unit = True
            continue
        out.append(s)
    is_dp_non_e = bool(re.search(r"\(\s*[0-8CPX]\s*/?\s*\)", upper_blk))
    is_eia_motion = bool(re.search(r"\(\s*E\s*/?\s*\)", upper_blk)) and any(
        re.search(r"\bG0*[0-3]\b|[XYZ]", ln.upper()) for ln in out
    )
    return _prepend_dp_mdi_modal(out, is_dp_non_e=is_dp_non_e, is_eia_motion=is_eia_motion)


def _normalize_single_mdi_dp_line(raw_line: str) -> tuple[str, str]:
    """Normalize one single-line MDI command; returns ``(normalized, 'dp' | 'gcode')``."""
    s = raw_line.strip()
    if not s:
        return "", "gcode"
    m = re.match(
        r"^\s*(?P<slash>/\s*)?(?P<n>N\s*(?:\d+(?:\.\d*)?|\.\d+)\s*)?(?P<body>.*)$",
        s,
        re.IGNORECASE,
    )
    if m is None:
        return s, "gcode"
    prefix = ""
    if m.group("slash"):
        prefix += "/ "
    if m.group("n"):
        prefix += m.group("n").strip() + " "
    body = (m.group("body") or "").strip()
    if not body:
        return s, "gcode"

    def _end_dollar(txt: str) -> str:
        return txt if txt.endswith(("$", "#")) else (txt + "$")

    # 1. Parenthesized Extended Cycle: (X5)..., (X 5)..., (XG5)..., (X)G5..., (X) G5...
    mx_paren = re.match(
        r"^\(\s*X\s*(?:G?\s*(?P<g>\d+))?\s*\)\s*(?:G\s*(?P<g2>\d+)\b)?(?P<tail>.*)$",
        body,
        re.IGNORECASE,
    )
    if mx_paren:
        g_val = mx_paren.group("g") or mx_paren.group("g2")
        tail = (mx_paren.group("tail") or "").strip()
        head = f"(X)G{g_val}" if g_val else "(X)"
        joined = f"{head} {tail}" if tail else head
        return _end_dollar(f"{prefix}{joined}"), "dp"

    # 2. Parenthesized classic ConvoMill events: (0)-(9), (0/), (C), (E), (S), (P), (R), (T), (M)
    if re.match(r"^\(\s*[0-9CESPRTM]\s*/?\s*\)", body, re.IGNORECASE):
        return _end_dollar(f"{prefix}{body}"), "dp"

    # 3. Unparenthesized X G<num> ... (unambiguous Extended Cycle; bare X without number isn't G-code)
    mx_g = re.match(r"^X\s+G\s*(?P<g>\d+)\b(?P<tail>.*)$", body, re.IGNORECASE)
    if mx_g:
        tail = (mx_g.group("tail") or "").strip()
        joined = f"(X)G{mx_g.group('g')} {tail}" if tail else f"(X)G{mx_g.group('g')}"
        return _end_dollar(f"{prefix}{joined}"), "dp"

    # 4. Unparenthesized X<1..19> ... shorthand when unambiguous vs RS274NGC X-axis motion
    mx_short = re.match(r"^X(?P<g>\d+)\s+(?P<tail>.+)$", body, re.IGNORECASE)
    if mx_short:
        g_num = int(mx_short.group("g"))
        tail = mx_short.group("tail").strip()
        tail_u = tail.upper()
        starts_with_gm = bool(re.match(r"^[GM]\d", tail_u))
        has_cycle_evidence = (
            tail_u.endswith(("$", "#"))
            or bool(re.search(r"(?:^|\s)X[+-]?(?:\d|\.)", tail_u))
            or (
                not re.search(r"\bM0*6\b", tail_u)
                and bool(re.search(r"(?:^|\s)[LHWUVDKQBT][+-]?(?:\d|\.)", tail_u))
            )
            or bool(re.search(r"(?:^|\s)[NS]\d{1,2}(?!\d)", tail_u))
        )
        if 1 <= g_num <= 19 and not starts_with_gm and has_cycle_evidence:
            return _end_dollar(f"{prefix}(X)G{g_num} {tail}"), "dp"

    # 5. Unparenthesized classic events: 0..9, C, S (setup, never S1200 spindle), R, E
    m_num = re.match(r"^(?P<eid>[0-9])\s+(?P<tail>[A-Z].*)$", body, re.IGNORECASE)
    if m_num:
        return _end_dollar(f"{prefix}({m_num.group('eid')}) {m_num.group('tail').strip()}"), "dp"

    m_c = re.match(r"^C(?:\s+(?P<tail>[GRDLISJTKABCZF].*)|\s*$)", body, re.IGNORECASE)
    if m_c:
        tail = (m_c.group("tail") or "").strip()
        joined = f"(C) {tail}" if tail else "(C)"
        return _end_dollar(f"{prefix}{joined}"), "dp"

    m_s = re.match(r"^S\s+(?P<tail>[PABIJX][+-]?(?:\d|\.).*)$", body, re.IGNORECASE)
    if m_s:
        return _end_dollar(f"{prefix}(S) {m_s.group('tail').strip()}"), "dp"

    m_r = re.match(r"^R\s+(?P<tail>[XYZGRWSTPD]\S*.*)$", body, re.IGNORECASE)
    if m_r:
        return _end_dollar(f"{prefix}(R) {m_r.group('tail').strip()}"), "dp"

    m_e = re.match(r"^E\s+(?P<tail>[GMXYZFST]\S*.*)$", body, re.IGNORECASE)
    if m_e:
        return _end_dollar(f"{prefix}(E) {m_e.group('tail').strip()}"), "dp"

    return s, "gcode"


def normalize_mdi_dp_block(cmd_txt: str) -> tuple[str, str]:
    """Classify and normalize MDI text into ``(normalized_text, 'dp' | 'gcode')``."""
    lines = [ln.strip() for ln in (cmd_txt or "").splitlines() if ln.strip()]
    if not lines:
        return "", "gcode"
    if len(lines) == 1:
        return _normalize_single_mdi_dp_line(lines[0])
    normed: list[str] = []
    any_dp = False
    for idx, ln in enumerate(lines):
        nln, kind = _normalize_single_mdi_dp_line(ln)
        if kind == "dp":
            any_dp = True
            normed.append(nln)
        elif idx == 0 and ln.startswith("(") and ln.endswith((")", ")$", ")#")):
            normed.append(ln)
        elif idx == len(lines) - 1 and ln.upper() == "END":
            normed.append("END")
        else:
            normed.append(nln)
    if any_dp:
        return "\n".join(normed), "dp"
    return "\n".join(lines), "gcode"


def translate_mdi_dp_block(
    cmd_txt: str,
    *,
    units: str = "inch",
    pos_work: tuple[float, float, float] | list[float] | None = None,
    tool: int = 0,
    feed: float = 0.0,
    extra_offsets: dict[int, tuple[float, float, float]] | None = None,
) -> tuple[list[str], str]:
    """Translate single-block (or small multi-block) ConvoMill MDI to executable RS274NGC lines.

    Standard RS274NGC G-code commands pass through unchanged. Returns ``(ngc_lines, '')``
    on success or ``([], error_message)`` on validation/translation failure.
    """
    norm_txt, kind = normalize_mdi_dp_block(cmd_txt)
    if not norm_txt:
        return [], "Empty MDI command"
    if kind != "dp":
        return [ln.strip() for ln in norm_txt.splitlines() if ln.strip()], ""

    eff_units = "mm" if str(units).lower() == "mm" else "inch"
    src_lines = norm_txt.splitlines()
    has_wrapper = bool(
        len(src_lines) >= 2
        and src_lines[0].strip().startswith("(")
        and not _DP_BLOCK_RE.match(src_lines[0].strip())
        and src_lines[-1].strip().upper() == "END"
    )
    dp_src = norm_txt + "\n" if has_wrapper else f"(MDI)\n{norm_txt}\nEND\n"
    try:
        prog = _parse_dp(dp_src)
    except Exception as exc:
        return [], str(exc)
    if prog.diag.errors:
        return [], "; ".join(str(e) for e in prog.diag.errors)

    opts = Options(units=eff_units, name="MDI.DP", extra_offsets=extra_offsets)
    ex = _DpExecutor(prog, opts)
    st = ex.state
    if pos_work is not None and len(pos_work) >= 3:
        st.prog = [float(pos_work[0]), float(pos_work[1]), float(pos_work[2])]
        st.out = list(st.prog)

    cur_tool = int(tool or 0)
    if cur_tool > 0:
        # Leave st.tool unset when an explicit (9) T<cur_tool> commands re-loading the active tool.
        reselects_same = any(
            getattr(b, "event", None) == "9"
            and any(w.letter == "T" and int(round(float(w.value))) == cur_tool for w in getattr(b, "words", ()) if w.value is not None)
            for b in prog.blocks
        )
        if not reselects_same:
            st.tool = cur_tool
            st.selected_tool = cur_tool
            st.h_offset = cur_tool
            st.d_offset = cur_tool

    if feed and float(feed) > 0:
        st.feed = float(feed)
        st.out_feed = float(feed)
    else:
        st.feed = 300.0 if eff_units == "mm" else 12.0
        st.out_feed = None

    try:
        ex.run()
    except Exception as exc:
        return [], str(exc)
    if prog.diag.errors:
        return [], "; ".join(str(e) for e in prog.diag.errors)

    upper_norm = norm_txt.upper()
    explicit_end_m = bool(re.search(r"\bM0*(?:2|30)\b", upper_norm))
    out: list[str] = []
    for raw in ex.lines:
        s = raw.strip()
        if not s or s.startswith("("):
            continue
        if not explicit_end_m and s.upper() in ("M2", "M30", "%"):
            continue
        out.append(s)

    if not out:
        if re.search(r"\(\s*S\s*/?\s*\)[^$#]*P0*0(?!\d)", upper_norm) or re.search(
            r"\(\s*E\s*/?\s*\)[^$#]*G0*(?:20|70)(?!\d)", upper_norm
        ):
            return ["G20"], ""
        if re.search(r"\(\s*S\s*/?\s*\)[^$#]*P0*1(?!\d)", upper_norm) or re.search(
            r"\(\s*E\s*/?\s*\)[^$#]*G0*(?:21|71)(?!\d)", upper_norm
        ):
            return ["G21"], ""
        return [], "Translated block produced no motion"

    is_dp_non_e = bool(re.search(r"\(\s*[0-8CPX]\s*/?\s*\)", upper_norm))
    is_eia_motion = bool(re.search(r"\(\s*E\s*/?\s*\)", upper_norm)) and any(
        re.search(r"\bG0*[0-3]\b|[XYZ]|^O<", ln.upper()) for ln in out
    )
    out = _prepend_dp_mdi_modal(out, is_dp_non_e=is_dp_non_e, is_eia_motion=is_eia_motion)
    return out, ""


class LinuxCNCBackend(BaseBackend):
    """Real LinuxCNC 2.9 control backend over `linuxcnc.stat` / `command`."""

    def __init__(self, ini_path: str | os.PathLike | None = None,
                 program_dir: str | os.PathLike | None = None):
        super().__init__(ini_path=ini_path, program_dir=program_dir)
        if _lcnc is None:
            raise RuntimeError("linuxcnc Python module is unavailable; run inside lcnc-env.sh or use MockBackend")
        self._lock = threading.RLock()
        self._stat_lock = threading.RLock()
        self.stat = _lcnc.stat()
        self.cmd = _lcnc.command()
        self.err = _lcnc.error_channel()
        # A second command channel used only for stops (stop_now), with its own small lock: a stop
        # never waits behind a program load, an MDI wait or anything else that holds self._lock.
        self._stop_lock = threading.Lock()
        self._stop_cmd = _lcnc.command()
        self._stop_stat = _lcnc.stat()
        self._spindle_selector = "AUTO"
        self._spindle_brake = "AUTO"
        self._coolant_selector = "AUTO"
        self._manual_spindle_rpm = 1200.0
        self._last_opened_file = ""
        self._last_opened_mtime: int = -1
        self._failed_sync_key: tuple[str, int] | None = None
        self._pending_program_open: bool = False
        self._axis_lock, self._axis_next = threading.Lock(), ""
        self._guard: subprocess.Popen | None = None         # stops a held jog when this service is gone (jog_guard.py)
        self._jogging: set[int] = set()
        self._hal = None
        self._hal_tc = None
        self._hal_tc_name = ""
        self._homes: threading.Thread | None = None          # homes the axes one after the other (home_all())
        self._hal_tc_can_write = False
        # Detect active INI on first poll if caller didn't force one
        try:
            self.stat.poll()
            if self.stat.ini_filename and Path(self.stat.ini_filename).is_file():
                self.ini_path = Path(self.stat.ini_filename)
        except Exception:
            pass
        self._init_toolchange_hal()

    def guard_jogs(self) -> None:
        """The program that stops a held jog when this one has ended or crashed. It has a session of its own: what ends this one does not end it first"""
        if self._guard is None or self._guard.poll() is not None:
            try:
                self._guard = subprocess.Popen([sys.executable, "-B", str(Path(__file__).with_name("jog_guard.py"))], stdin=subprocess.PIPE, start_new_session=True)
                os.set_blocking(self._guard.stdin.fileno(), False)
            except OSError as exc:
                self._guard = None
                self._record_error(f"jog guard: {exc}")

    def jog_beat(self) -> None:
        """Said all the while a jog is held, and once when it is let go. Never waits."""
        if self._guard is not None:
            try:
                os.write(self._guard.stdin.fileno(), b"h" if self._jogging else b"-")
            except OSError:
                pass

    def _let_go(self, axes) -> None:
        if self._jogging:
            self._jogging -= {int(a) for a in axes}
            self.jog_beat()

    def _lost_subs(self, gcode: str) -> str:
        lost = missing_subs(self.ini_path, gcode)
        if not lost:
            return ""
        return (f"LinuxCNC would not find the subroutine {lost[0]}. In the machine's INI, under [RS274NGC], add this folder to "
                f"SUBROUTINE_PATH and restart LinuxCNC: {folders.REPO / 'linuxcnc/subroutines'}")

    def _init_toolchange_hal(self) -> None:
        """Attach an in-process HAL component to handle M06 without a Tk popup."""
        try:
            import hal  # type: ignore[import-not-found]
        except Exception:
            return
        try:
            comp_name = f"dp-tc-{os.getpid()}"
            h = hal.component(comp_name)
            h.newpin("change", hal.HAL_BIT, hal.HAL_IN)
            h.newpin("changed", hal.HAL_BIT, hal.HAL_OUT)
            h.newpin("number", hal.HAL_S32, hal.HAL_IN)
            h.ready()
            sigs = {s["NAME"]: s for s in hal.get_info_signals()}
            try:
                pin = subprocess.run(["halcmd", "-s", "show", "pin", "iocontrol.0.tool-changed"], capture_output=True, text=True, timeout=10).stdout
                self.tool_change_waits = not loops_back(pin, {n: str(s.get("DRIVER") or "") for n, s in sigs.items()})
            except (OSError, subprocess.SubprocessError):
                pass

            sig_chg = next(
                (n for n, s in sigs.items() if s.get("DRIVER") == "iocontrol.0.tool-change"),
                "dp-tool-change" if "dp-tool-change" in sigs else ("tool-change" if "tool-change" in sigs else ""),
            )
            if sig_chg:
                hal.connect(f"{comp_name}.change", sig_chg)

            sig_num = next(
                (n for n, s in sigs.items() if s.get("DRIVER") == "iocontrol.0.tool-prep-number"),
                "dp-tool-number" if "dp-tool-number" in sigs else ("tool-prep-number" if "tool-prep-number" in sigs else ""),
            )
            if sig_num:
                hal.connect(f"{comp_name}.number", sig_num)

            can_write = False
            if not hal.pin_has_writer("iocontrol.0.tool-changed"):
                for cand in ("dp-tool-changed", "tool-changed"):
                    if cand in sigs and not sigs[cand].get("DRIVER"):
                        hal.connect(f"{comp_name}.changed", cand)
                        can_write = True
                        break
            self._hal = hal
            self._hal_tc = h
            self._hal_tc_name = comp_name
            self._hal_tc_can_write = self.tool_change_here = can_write
            self_ref = weakref.ref(self)
            atexit.register(lambda: (b := self_ref()) is not None and b.close())
        except Exception:
            if getattr(self, "_hal_tc", None) is not None:
                try:
                    self._hal_tc.exit()
                except Exception:
                    pass
            self._hal = None
            self._hal_tc = None
            self._hal_tc_name = ""
            self._hal_tc_can_write = False

    def close(self) -> None:
        with self._lock:
            h = self._hal_tc
            self._hal_tc = None
            self._hal_tc_can_write = False
            if h is not None:
                try:
                    h.exit()
                except Exception:
                    pass
        self._cleanup_work_dir()

    def _clear_hal_tool_changed(self) -> None:
        with self._lock:
            if self._hal_tc is not None and self._hal_tc_can_write:
                try:
                    if self._hal_tc["changed"]:
                        self._hal_tc["changed"] = False
                except Exception:
                    pass

    def _poll_hal_toolchange(self) -> tuple[bool, int]:
        h = self._hal_tc
        if h is None:
            return False, 0
        try:
            tc_active = bool(h["change"])
            if not tc_active:
                if self._hal_tc_can_write and h["changed"]:
                    h["changed"] = False
                return False, 0
            return True, int(h["number"])
        except Exception:
            return False, 0

    def confirm_tool_change(self) -> bool:
        with self._lock:
            h = self._hal_tc
            if h is None or not self._hal_tc_can_write:
                return False
            try:
                if not bool(h["change"]):
                    return False
                tnum = int(h["number"])
                h["changed"] = True
                self.last_status_note = (
                    f"Tool T{tnum} confirmed (CYCLE START)" if tnum > 0 else "Tool removal confirmed (CYCLE START)"
                )
                return True
            except Exception as exc:
                self._record_error(f"tool-changed HAL: {exc}")
                return False

    def _setup_mdi(self, code: str, done=None) -> tuple[bool, str]:
        """A setting by MDI, in effect when this returns."""
        seen = len(self._recent_errors(50))
        ok, msg = self.run_mdi(code)
        if not ok:
            return False, msg
        end = time.monotonic() + 4.0
        while time.monotonic() < end:
            with self._stat_lock:
                self.stat.poll()
                idle = self.stat.interp_state == _lcnc.INTERP_IDLE and self.stat.state != getattr(_lcnc, "RCS_EXEC", 2)
                if idle and (done is None or done(self.stat)):
                    return True, msg
            time.sleep(0.02)
        errs = self._recent_errors(50)
        return False, errs[-1] if len(errs) > seen else f"{code} was not carried out"

    def _on_length(self, row: int) -> tuple[bool, str]:
        if not row:
            return self._setup_mdi("G49", lambda s: abs(float(s.tool_offset[2])) < 1e-6)
        z = next((float(e.z_offset) for e in self.read_tool_table() if int(e.tool) == row), None)
        if z is None:
            return False, f"T{row} is not in the tool table"
        return self._setup_mdi(f"G43 H{row}", lambda s: abs(float(s.tool_offset[2]) - z) < 1e-4)

    def tool_in(self, tool: int, row: int) -> tuple[bool, str]:
        with self._lock:
            ok, msg = self._setup_mdi(f"M61 Q{tool}", lambda s: int(s.tool_in_spindle) == tool)
            return self._on_length(row) if ok else (ok, msg)

    def shift_z(self, z: float) -> tuple[bool, str]:
        with self._lock:
            if not z:
                self._setup_mdi("G40")          # (G92 is refused while a run that was broken off has left cutter compensation on)
                ok, msg = self._setup_mdi("G92.1", lambda s: max(abs(float(v)) for v in s.g92_offset[:3]) < 1e-9)
                if ok:                          # LinuxCNC writes its variable file with a change of mode: else a power cut now would bring it back
                    self._ensure_mode(_lcnc.MODE_AUTO)
                return ok, msg
            with self._stat_lock:
                self.stat.poll()
                prog_mm = self.stat.program_units == 2
            k = 1.0 if prog_mm == bool(self.ini_is_metric) else (25.4 if prog_mm else 1 / 25.4)
            return self._setup_mdi(f"G52 Z{z * k:.6f}", lambda s: abs(float(s.g92_offset[2]) - z) < 1e-4)

    def go_up(self, z: float) -> bool:
        """Straight up to this place on the machine (machine units), without waiting for it."""
        with self._lock:
            with self._stat_lock:
                self.stat.poll()
                prog_mm = self.stat.program_units == 2
                if z <= float(self.stat.actual_position[2]):
                    return False
            k = 1.0 if prog_mm == bool(self.ini_is_metric) else (25.4 if prog_mm else 1 / 25.4)
            return self._ensure_mode(_lcnc.MODE_MDI) and self._call(self.cmd.mdi, f"G90 G53 G0 Z{z * k:.5f}")

    def coolant_off(self) -> None:
        """Now, also in the middle of a program: until the program says it the next time."""
        self._call(self.cmd.flood, _lcnc.FLOOD_OFF)
        self._call(self.cmd.mist, _lcnc.MIST_OFF)

    def set_tool_length(self, row: int, at: float) -> tuple[bool, str]:
        with self._lock:
            with self._stat_lock:
                self.stat.poll()
                prog_mm = self.stat.program_units == 2
            k = 1.0 if prog_mm == bool(self.ini_is_metric) else (25.4 if prog_mm else 1 / 25.4)
            ok, msg = self._setup_mdi(f"G10 L10 P{row} Z{at * k:.6f}")
            return self._on_length(row) if ok else (ok, msg)

    def set_table_length(self, row: int, z: float) -> tuple[bool, str]:
        with self._lock:
            with self._stat_lock:
                self.stat.poll()
                prog_mm = self.stat.program_units == 2
            k = 1.0 if prog_mm == bool(self.ini_is_metric) else (25.4 if prog_mm else 1 / 25.4)
            ok, msg = self._setup_mdi(f"G10 L1 P{row} Z{z * k:.6f}")
            return self._on_length(row) if ok else (ok, msg)

    def _axis_sync_file(self) -> Path:
        env_path = os.environ.get("CONVOMILL_AXIS_SYNC_FILE")
        if env_path:
            return Path(env_path)
        home_dir = os.environ.get("HOME") or str(Path.home())
        return Path(home_dir) / ".convomill-axis-sync"

    def _notify_axis_open(self, ngc_path: str) -> None:
        if not ngc_path:
            return
        abs_path = os.path.abspath(ngc_path)
        sync_path = self._axis_sync_file()
        payload = f"{time.time_ns()}\t{abs_path}\n"
        try:
            sync_path.parent.mkdir(parents=True, exist_ok=True)
            fd, tmp_name = tempfile.mkstemp(prefix=".axis-sync-", dir=str(sync_path.parent))
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as fh:
                    fh.write(payload)
                os.replace(tmp_name, sync_path)
            except Exception:
                try:
                    os.unlink(tmp_name)
                except OSError:
                    pass
        except OSError:
            pass

        # (Axis would stop at a tool that is not in the table, with a box, and while that is open it takes no other program: it went on showing this one while the next one ran)
        asks = {int(t) for t in re.findall(r"^\s*(?:N\d+\s*)?T(\d+)\s+M0?6\b", getattr(self, "_gcode_text", "") or "", re.M | re.I)}
        self._axis_waits = ngc_path if asks and asks - {int(e.tool) for e in self.read_tool_table()} else ""
        if self._axis_waits:
            return
        ready_path = Path(str(sync_path) + ".ready")
        if not ready_path.is_file() and os.environ.get("DISPLAY") and shutil.which("axis-remote"):
            with self._axis_lock:
                self._axis_next = abs_path
                if self.axis_opens:
                    return
                self.axis_opens = True
            threading.Thread(target=self._axis_remote, daemon=True).start()

    def axis_again(self) -> None:
        """Before a start: the tools may be in the table by now"""
        if self._axis_waits and self._axis_waits == self._ngc_path:
            self._notify_axis_open(self._axis_waits)

    def _axis_remote(self) -> None:
        """Axis opens the program too, for its picture, and gives it to LinuxCNC once more. While it draws a long one, or asks something, the next one waits. So one at a
        time, the newest last, and no run begins meanwhile (server.py): else Axis could give LinuxCNC an older one just as it starts. It hands it over first and draws
        then: after half a minute only its window is still busy."""
        while True:
            with self._axis_lock:
                path, self._axis_next = self._axis_next, ""
                if not path:
                    self.axis_opens = False
                    return
            try:
                subprocess.run(["axis-remote", path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=30, check=False)
            except (OSError, subprocess.SubprocessError):
                pass

    def _call(self, fn, *args, wait: bool = False, timeout: float = 0.25) -> bool:
        with self._lock:
            try:
                fn(*args)
                if wait:
                    rc = self.cmd.wait_complete(timeout)
                    rcs_err = getattr(_lcnc, "RCS_ERROR", 3)
                    if rc == -1:
                        self._record_error(f"{getattr(fn, '__name__', 'cmd')} timed out")
                        return False
                    if rc == rcs_err:
                        self._record_error(f"{getattr(fn, '__name__', 'cmd')} rejected by NML")
                        return False
                return True
            except Exception as exc:
                self._record_error(str(exc))
                return False

    def _ensure_mode(self, mode_const: int) -> bool:
        with self._lock:
            try:
                with self._stat_lock:
                    self.stat.poll()
                    if self.stat.task_mode == mode_const:
                        return True
                    if self.stat.estop or self.stat.task_state != _lcnc.STATE_ON:
                        return False
                if not self._call(self.cmd.mode, mode_const, wait=True, timeout=0.5):
                    return False
                with self._stat_lock:
                    self.stat.poll()
                    return bool(self.stat.task_mode == mode_const)
            except Exception as exc:
                self._record_error(str(exc))
                return False

    def poll(self) -> MachineState:
        with self._stat_lock:
            try:
                self.stat.poll()
            except Exception as exc:
                self._record_error(f"stat.poll: {exc}")
                return MachineState(
                    estop=True,
                    machine_on=False,
                    errors=self._recent_errors(8),
                    backend_name="linuxcnc",
                    connected=False,
                )

            while True:
                try:
                    ev = self.err.poll()
                except Exception:
                    break
                if not ev:
                    break
                kind, text = ev
                clean_txt = str(text or "").strip()
                if clean_txt and "EMC_TASK_PLAN_SYNCH" not in clean_txt:        # (Axis asks for that whenever it opens a program: refused, and nothing is amiss)
                    if kind in (_lcnc.NML_ERROR, _lcnc.OPERATOR_ERROR):
                        prefix = "ERROR: " if kind == _lcnc.NML_ERROR else "OP ERR: "
                        self._record_error(prefix + clean_txt)
                    else:
                        self.last_status_note = clean_txt

            s = self.stat
            actual = s.actual_position
            g5x = s.g5x_offset
            g92 = s.g92_offset
            tool_off = s.tool_offset
            pos_mach = (float(actual[0]), float(actual[1]), float(actual[2]))
            pos_work = (
                float(actual[0] - g5x[0] - g92[0] - tool_off[0]),
                float(actual[1] - g5x[1] - g92[1] - tool_off[1]),
                float(actual[2] - g5x[2] - g92[2] - tool_off[2]),
            )
            dtg = (float(s.dtg[0]), float(s.dtg[1]), float(s.dtg[2]))
            homed = (bool(s.homed[0]), bool(s.homed[1]), bool(s.homed[2]))
            all_homed = all(homed)

            sp0 = s.spindle[0] if getattr(s, "spindle", None) else {}
            if isinstance(sp0, dict):
                sp_speed = float(sp0.get("speed", 0.0))
                sp_dir_val = int(sp0.get("direction", 0))
                sp_ovr = int(round(float(sp0.get("override", 1.0)) * 100.0))
                sp_brake = "ON" if sp0.get("brake", 0) else "OFF"
            else:
                sp_speed = float(getattr(sp0, "speed", 0.0))
                sp_dir_val = int(getattr(sp0, "direction", 0))
                sp_ovr = int(round(float(getattr(sp0, "override", 1.0)) * 100.0))
                sp_brake = "ON" if getattr(sp0, "brake", 0) else "OFF"
            sp_dir = "CW" if sp_dir_val > 0 else ("CCW" if sp_dir_val < 0 else "STOP")

            ov_axes = []
            for idx, name in enumerate(("X", "Y", "Z")):
                j = s.joint[idx]
                if j["min_hard_limit"] or j["min_soft_limit"]:
                    ov_axes.append(f"{name}-")
                if j["max_hard_limit"] or j["max_soft_limit"]:
                    ov_axes.append(f"{name}+")

            s_file = str(s.file or "")
            raw_exec_line, motion_line = int(s.current_line or s.motion_line or 0), int(s.motion_line or 0)
            call_level = int(getattr(s, "call_level", 0) or 0)
            servo_hz = int(round(1.0 / max(1e-6, float(s.cycle_time or 0.001))))
            if servo_hz > 2000:
                servo_hz = 1000
            estop_val = bool(s.estop)
            task_on = s.task_state == _lcnc.STATE_ON
            cur_vel_ipm = float(s.current_vel) * 60.0
            feed_ovr = int(round(float(s.feedrate) * 100.0))
            rapid_ovr = int(round(float(getattr(s, "rapidrate", 1.0)) * 100.0))
            flood_val = bool(s.flood)
            mist_val = bool(s.mist)
            t_mode = TASK_MODE_NAMES.get(int(s.task_mode), "MANUAL")
            i_state = INTERP_STATE_NAMES.get(int(s.interp_state), "IDLE")
            if self.probing and i_state == "IDLE":
                i_state = "WAITING"
            paused_val = bool(s.paused)
            tool_sp = int(s.tool_in_spindle)
            g5x_idx = int(s.g5x_index)
            g5x_off = (float(g5x[0]), float(g5x[1]), float(g5x[2]))
            g92_off = (float(g92[0]), float(g92[1]), float(g92[2]))
            opt_stop = bool(getattr(s, "optional_stop", False))
            blk_del = bool(getattr(s, "block_delete", False))
            gcodes_t = tuple(int(g) for g in getattr(s, "gcodes", ()) if int(g) >= 0)
            prog_units_str = "mm" if s.program_units == 2 else "inch"

        if is_splash(s_file):
            s_file = ""
        if call_level > 0 or is_subroutine(s_file):
            s_file = self._last_opened_file         # (while a subroutine runs LinuxCNC can name its file: that is not the program)
        # Lock order: _lock -> _stat_lock -> _err_lock. Sync outside _stat_lock.
        s_mtime = -1
        if s_file:
            try:
                s_mtime = int(Path(s_file).stat().st_mtime_ns)
            except OSError:
                s_mtime = -1
        with self._lock:
            same_open = bool(s_file and s_file == self._last_opened_file and (s_mtime <= 0 or s_mtime == self._last_opened_mtime))
            same_ngc = bool(s_file and s_file == self._ngc_path and (s_mtime <= 0 or s_mtime == self._last_opened_mtime))
            need_sync = bool(
                s_file
                and not same_open
                and not same_ngc
                and (s_file, s_mtime) != getattr(self, "_failed_sync_key", None)
            )
            sync_gen = self._load_gen
        if need_sync:
            with self._sync_lock:
                with self._lock:
                    same_open2 = bool(s_file and s_file == self._last_opened_file and (s_mtime <= 0 or s_mtime == self._last_opened_mtime))
                    same_ngc2 = bool(s_file and s_file == self._ngc_path and (s_mtime <= 0 or s_mtime == self._last_opened_mtime))
                    still_need = (
                        self._load_gen == sync_gen
                        and bool(
                            s_file
                            and not same_open2
                            and not same_ngc2
                            and (s_file, s_mtime) != getattr(self, "_failed_sync_key", None)
                        )
                    )
                if still_need:
                    sync_ok = self._sync_external_file(s_file, expected_gen=sync_gen)
                    with self._lock:
                        if self._load_gen == sync_gen:
                            if sync_ok:
                                self._failed_sync_key = None
                                self._last_opened_file = s_file
                                self._last_opened_mtime = s_mtime
                            else:
                                self._failed_sync_key = (s_file, s_mtime)
        with self._lock:
            if i_state == "IDLE" and raw_exec_line <= 0:
                self._last_main_exec_line = 0
            eff_raw_line, self._last_main_exec_line = resolve_main_exec_line(
                raw_exec_line,
                call_level=call_level,
                ngc_line_count=self._ngc_line_count,
                last_main_line=self._last_main_exec_line,
                sub_call_lines=[n for n in self._ngc_sub_call_lines if n >= self.run_from],
            )
            exec_line = eff_raw_line
            if self._is_dp_source and exec_line in self._dp_source_map:
                exec_line = self._dp_source_map[exec_line]
            tc_active, tc_num = self._poll_hal_toolchange()
            sp_brake_val = self._spindle_brake if self._spindle_brake != "AUTO" else sp_brake
            sp_sel_val = self._spindle_selector
            cl_sel_val = self._coolant_selector
            prog_file_val = Path(s_file).name if s_file else self._program_title

        return MachineState(
            estop=estop_val,
            machine_on=task_on,
            homed=homed,
            all_homed=all_homed,
            pos_work=pos_work,
            pos_mach=pos_mach,
            dtg=dtg,
            feed_rate=cur_vel_ipm,
            feed_override=feed_ovr,
            spindle_override=sp_ovr,
            rapid_override=rapid_ovr,
            spindle_rpm=abs(sp_speed),
            spindle_dir=sp_dir,
            spindle_brake=sp_brake_val,
            spindle_selector=sp_sel_val,
            coolant_flood=flood_val,
            coolant_mist=mist_val,
            coolant_selector=cl_sel_val,
            task_mode=t_mode,
            interp_state=i_state,
            paused=paused_val,
            exec_line=exec_line,
            program_file=prog_file_val,
            tool_in_spindle=tool_sp,
            tool_offset=(float(tool_off[0]), float(tool_off[1]), float(tool_off[2])),
            tool_change=tc_active,
            tool_change_number=tc_num,
            g5x_index=g5x_idx,
            g5x_offset=g5x_off,
            overtravel=" ".join(ov_axes),
            optional_stop=opt_stop,
            block_delete=blk_del,
            active_gcodes=gcodes_t,
            errors=self._recent_errors(8),
            backend_name="linuxcnc",
            connected=True,
            servo_per_s=servo_hz,
            program_units=prog_units_str,
            raw_exec_line=eff_raw_line,
            motion_line=0 if self._ngc_sub_call_lines else motion_line,
            probe_on=bool(getattr(s, "probe_val", 0)),
            g92_offset=g92_off,
        )

    def _sync_external_file(self, path_str: str, expected_gen: int | None = None) -> bool:
        p = Path(path_str)
        if not p.is_file():
            return False
        try:
            txt = p.read_text(encoding="utf-8", errors="replace")
            mtime = int(p.stat().st_mtime_ns)
        except OSError:
            return False
        with self._lock:
            # our own translated program, opened only now (it was made with the machine off), or the rest of
            # it from a tool change on: nobody else's file
            # (that rest is written anew for every tool that is measured, and may just now have been: whatever was read of it, it is ours)
            is_, own = lambda f: bool(f) and os.path.realpath(p) == os.path.realpath(f), self._gcode_text or ""  # noqa: E731
            if is_(self._rest_file[0]) or (own and is_(self._ngc_path) and txt.rstrip() == own.rstrip()):
                self._last_opened_file, self._last_opened_mtime = path_str, mtime
                self._pending_program_open = False
                return True
        if p.suffix.lower() == ".dp" or _looks_like_dp(txt):
            units, extra = self._resolve_file_translate_args(p)
            ok, _, _, _, _, _ = self._prepare_program(
                txt, name=p.name, units=units, extra_offsets=extra, expected_gen=expected_gen
            )
            if ok:
                with self._lock:
                    if expected_gen is None or self._load_gen == expected_gen:
                        self._pending_program_open = False
            return ok
        try:
            segs, _ = load_program_segments(p)
        except Exception:
            return False
        with self._lock:
            if expected_gen is not None and self._load_gen != expected_gen:
                return False
            self._dp_source_map = {}
            self._is_dp_source = False
            self._program_title = p.name
            self._source_text = txt
            self._source_lines = [ln.rstrip() for ln in txt.splitlines()]
            self._gcode_text = txt
            self._ngc_path = str(p)
            self._segments = segs
            self._program_units_hint = _infer_gcode_units(txt)
            self._program_initial_units_hint = _infer_initial_gcode_units(txt)
            self._loaded_extra_offsets = None
            self._pending_program_open = False
            self._program_version += 1
        return True

    def stop_now(self, kind: str, axes=(0, 1, 2)) -> bool:
        """Send a stop at once on the stop channel, without taking self._lock.

        kind: "estop" puts LinuxCNC in E-stop; "abort" aborts whatever runs; "pause" pauses a
        running program or MDI and otherwise stops jogs, as motion_stop does; "jog" stops the
        jogs of the given axes. It does not wait for LinuxCNC to finish the command. The caller
        then runs the normal command as well (bookkeeping, tool-change reset); a stop sent twice
        is harmless. Returns False only when the command could not be sent."""
        with self._stop_lock:
            try:
                if kind == "estop":
                    self._stop_cmd.state(_lcnc.STATE_ESTOP)
                    self._let_go((0, 1, 2))
                    return True
                if kind == "abort":
                    self._stop_cmd.abort()
                    self._let_go((0, 1, 2))
                    return True
                s = self._stop_stat
                s.poll()
                if kind == "pause" and s.interp_state != _lcnc.INTERP_IDLE and not s.paused:
                    self._stop_cmd.auto(_lcnc.AUTO_PAUSE)
                    return True
                if kind not in ("pause", "jog"):
                    raise ValueError(f"unknown stop {kind!r}")
                if s.estop or s.task_state != _lcnc.STATE_ON or s.task_mode != _lcnc.MODE_MANUAL:
                    return True                 # nothing can be jogging
                jjog = 0 if all(bool(s.homed[i]) for i in range(3)) else 1
                for a in axes:
                    self._stop_cmd.jog(_lcnc.JOG_STOP, jjog, int(a))
                self._let_go(axes)
                return True
            except Exception as exc:
                # _record_error takes self._lock, which may be held for a while: record it later
                threading.Thread(target=self._record_error, args=(f"stop channel ({kind}): {exc}",),
                                 daemon=True).start()
                return False

    def set_estop(self, on: bool) -> bool:
        if on:
            self._clear_hal_tool_changed()
            with self._lock:
                self._spindle_selector = "AUTO"
                self._spindle_brake = "AUTO"
                self._coolant_selector = "AUTO"
        target = _lcnc.STATE_ESTOP if on else _lcnc.STATE_ESTOP_RESET
        return self._call(self.cmd.state, target, wait=True)

    def _comes_to(self, state, seconds: float = 1.5) -> bool:
        end = time.monotonic() + seconds
        while True:
            with self._stat_lock:
                self.stat.poll()
                if state(self.stat):
                    return True
            if time.monotonic() > end:
                return False
            time.sleep(0.02)

    def machine_on(self, enable: bool = True) -> bool:
        with self._lock:
            with self._stat_lock:
                self.stat.poll()
                is_estop = bool(self.stat.estop)
            if enable:
                # (LinuxCNC's own screen may give it commands at the same moment, and then the answer to this one is not seen: what counts is the state that it comes to)
                if is_estop:
                    if not self._call(self.cmd.state, _lcnc.STATE_ESTOP_RESET) or not self._comes_to(lambda s: not s.estop):
                        return False
                if not self._call(self.cmd.state, _lcnc.STATE_ON):
                    return False
                ok = self._comes_to(lambda s: not s.estop and s.task_state == _lcnc.STATE_ON)
                if not ok:
                    self._record_error("MACHINE OFF / ESTOP STILL LATCHED")
                return ok
            return self._call(self.cmd.state, _lcnc.STATE_OFF, wait=True)

    def reset(self) -> bool:
        self._clear_hal_tool_changed()
        ok = self._call(self.cmd.abort)
        self.clear_errors()
        return ok

    def home_axis(self, axis_idx: int) -> bool:
        with self._lock:
            if not self._ensure_mode(_lcnc.MODE_MANUAL):
                return False
            self._call(self.cmd.teleop_enable, 0, wait=True)
            return self._call(self.cmd.home, int(axis_idx))

    def home_all(self) -> bool:
        with self._lock:
            if not self._ensure_mode(_lcnc.MODE_MANUAL):
                return False
            self._call(self.cmd.teleop_enable, 0, wait=True)
            # (LinuxCNC's own "home all" passes over a joint without a HOME_SEQUENCE, and says nothing. That is how StepConf writes a mill without home switches)
            left = [j for j in (2, 0, 1) if not ini_value(self.ini_path, f"JOINT_{j}", "HOME_SEQUENCE").strip()]
            if not left:
                return self._call(self.cmd.home, -1)
            if self._homes is not None and self._homes.is_alive():
                return True
            self._homes = threading.Thread(target=self._home_each, args=(left,), name="home-each", daemon=True)
            self._homes.start()
            return True

    def _home_each(self, left: list[int]) -> None:
        """Those that LinuxCNC homes together, then the others one after the other, Z first: out of the way before X and Y move to their switches"""
        for j in ([-1] if len(left) < 3 else []) + left:
            mine = [j] if j >= 0 else [i for i in range(3) if i not in left]
            if not self._call(self.cmd.home, j) or not self._homed(mine):
                self._record_error(f"{' and '.join('XYZ'[i] for i in mine)} was not homed. Home each axis in LinuxCNC's own window: it says there what is wrong")
                return

    def _homed(self, joints: list[int], begins: float = 1.5, most: float = 300.0) -> bool:
        """It has come to its end, with these homed; False: it never began, or was stopped"""
        at, seen = time.monotonic(), False
        while time.monotonic() - at < most:
            time.sleep(0.05)
            with self._stat_lock:
                self.stat.poll()
                moves, done = any(self.stat.joint[i]["homing"] for i in joints), all(self.stat.homed[i] for i in joints)
                off = self.stat.task_state != _lcnc.STATE_ON
            seen = seen or moves
            if off:
                return False
            if not moves and done and (seen or time.monotonic() - at > 0.4):
                return True
            if not moves and not done and (seen or time.monotonic() - at > begins):
                return False
        return False

    def jog_continuous(self, axis_idx: int, direction: int, vel_ips: float = 0.5) -> bool:
        with self._lock:
            if not self._ensure_mode(_lcnc.MODE_MANUAL):
                return False
            with self._stat_lock:
                self.stat.poll()
                all_homed = all(bool(self.stat.homed[i]) for i in range(3))
            jjog = 0 if all_homed else 1
            self._call(self.cmd.teleop_enable, 1 if all_homed else 0, wait=True)
            if self._guard is not None:
                self.guard_jogs()               # (should it have ended)
            self._jogging.add(int(axis_idx))
            self.jog_beat()
            return self._call(self.cmd.jog, _lcnc.JOG_CONTINUOUS, jjog, int(axis_idx), float(direction) * abs(vel_ips))

    def jog_stop(self, axis_idx: int) -> bool:
        with self._lock:
            with self._stat_lock:
                self.stat.poll()
                if self.stat.estop or self.stat.task_state != _lcnc.STATE_ON:
                    return True
                if self.stat.task_mode != _lcnc.MODE_MANUAL:
                    return True
                all_homed = all(bool(self.stat.homed[i]) for i in range(3))
            jjog = 0 if all_homed else 1
            ok = self._call(self.cmd.jog, _lcnc.JOG_STOP, jjog, int(axis_idx))
            self._let_go((axis_idx,))
            return ok

    def jog_increment(self, axis_idx: int, distance: float, vel_ips: float = 0.5) -> bool:
        if abs(distance) < 1e-9:
            return True
        with self._lock:
            if not self._ensure_mode(_lcnc.MODE_MANUAL):
                return False
            with self._stat_lock:
                self.stat.poll()
                all_homed = all(bool(self.stat.homed[i]) for i in range(3))
            jjog = 0 if all_homed else 1
            self._call(self.cmd.teleop_enable, 1 if all_homed else 0, wait=True)
            vel = abs(vel_ips) if distance >= 0 else -abs(vel_ips)
            return self._call(self.cmd.jog, _lcnc.JOG_INCREMENT, jjog, int(axis_idx), vel, abs(distance))

    def set_feed_override(self, pct: int) -> bool:
        pct = max(0, min(150, int(pct)))
        return self._call(self.cmd.feedrate, pct / 100.0)

    def set_spindle_override(self, pct: int) -> bool:
        pct = max(50, min(120, int(pct)))
        return self._call(self.cmd.spindleoverride, pct / 100.0, 0)

    def set_rapid_override(self, pct: int) -> bool:
        pct = max(0, min(100, int(pct)))
        return self._call(self.cmd.rapidrate, pct / 100.0)

    def set_spindle(self, selector: str | None = None, brake: str | None = None) -> bool:
        with self._lock:
            with self._stat_lock:
                self.stat.poll()
                blocked = bool(self.stat.estop or self.stat.task_state != _lcnc.STATE_ON)
                sp0 = self.stat.spindle[0] if self.stat.spindle else {}
            if blocked:
                return False
            if selector is not None:
                sel = selector.upper()
                self._spindle_selector = sel
                if sel == "CW":
                    self._call(self.cmd.spindle, _lcnc.SPINDLE_FORWARD, self._manual_spindle_rpm, 0)
                elif sel == "CCW":
                    self._call(self.cmd.spindle, _lcnc.SPINDLE_REVERSE, self._manual_spindle_rpm, 0)
                elif sel == "OFF":
                    self._call(self.cmd.spindle, _lcnc.SPINDLE_OFF, 0)
            if brake is not None:
                brk = brake.upper()
                self._spindle_brake = brk
                if brk == "OFF":
                    self._call(self.cmd.brake, _lcnc.BRAKE_RELEASE)
                elif brk == "AUTO":
                    spd = sp0.get("speed", 0.0) if isinstance(sp0, dict) else getattr(sp0, "speed", 0.0)
                    self._call(self.cmd.brake, _lcnc.BRAKE_ENGAGE if abs(spd) < 1e-3 else _lcnc.BRAKE_RELEASE)
            return True

    def set_coolant(self, selector: str) -> bool:
        with self._lock:
            with self._stat_lock:
                self.stat.poll()
                blocked = bool(self.stat.estop or self.stat.task_state != _lcnc.STATE_ON)
            if blocked:
                return False
            sel = selector.upper()
            self._coolant_selector = sel
            if sel == "MAN":
                return self._call(self.cmd.flood, _lcnc.FLOOD_ON)
            if sel == "OFF":
                ok1 = self._call(self.cmd.flood, _lcnc.FLOOD_OFF)
                ok2 = self._call(self.cmd.mist, _lcnc.MIST_OFF)
                return ok1 and ok2
            return True

    def cycle_start(self, single_block: bool = False) -> bool:
        with self._lock:
            tc_active, _ = self._poll_hal_toolchange()
            if tc_active:
                if self.confirm_tool_change():
                    return True
                if not self._hal_tc_can_write:
                    self._record_error("LinuxCNC's own window asks for this tool: press Continue or OK there")
                return False
            with self._stat_lock:
                self.stat.poll()
                paused = bool(self.stat.paused)
                stat_file = self.stat.file
            if paused:
                step_mode = _lcnc.AUTO_STEP if single_block else _lcnc.AUTO_RESUME
                return self._call(self.cmd.auto, step_mode)
            if not self._ensure_mode(_lcnc.MODE_AUTO):
                return False
            rest, self._rest = self._rest, None
            path = self._ngc_path
            if rest and path:
                path = str(self.work_dir / (Path(path).stem + ".rest"))      # not a program of its own: no .ngc
                self._rest_file = (path, rest[1])
                Path(path + ".new").write_text(rest[1], encoding="utf-8")
                os.replace(path + ".new", path)         # (never half of it for whoever reads it now)
            if path and (rest or stat_file != path or self._pending_program_open):
                if not self._call(self.cmd.program_open, path, wait=True, timeout=2.0):
                    return False
                with self._stat_lock:
                    self.stat.poll()
                    opened_file = self.stat.file
                if opened_file != path:
                    self._record_error(f"Failed to open program: {Path(path).name}")
                    return False
                self._pending_program_open = False
                self._last_opened_file, self._last_opened_mtime = path, int(Path(path).stat().st_mtime_ns)
            self.run_from = rest[0] if rest else 0
            if not self._source_lines:
                self._record_error("Cannot run cycle: no program loaded")
                return False
            # (a run that was ended in the middle of a tap leaves the overrides off, M49: the slider for the feed would be dead in this one)
            with self._stat_lock:
                self.stat.poll()
                dead = [q for q, on in ((self.cmd.set_feed_override, getattr(self.stat, "feed_override_enabled", True)), (self.cmd.set_spindle_override, self.stat.spindle[0].get("override_enabled", True))) if not on]
            for switch in dead:
                self._call(switch, 1)
            if single_block:
                return self._call(self.cmd.auto, _lcnc.AUTO_STEP)
            return self._call(self.cmd.auto, _lcnc.AUTO_RUN, 0)

    def motion_stop(self) -> bool:
        with self._lock:
            with self._stat_lock:
                self.stat.poll()
                active_prog = bool(self.stat.interp_state != _lcnc.INTERP_IDLE and not self.stat.paused)
                is_manual = (self.stat.task_mode == _lcnc.MODE_MANUAL)
            if active_prog:
                return self._call(self.cmd.auto, _lcnc.AUTO_PAUSE)
            if is_manual:
                for idx in range(3):
                    self.jog_stop(idx)
            return True

    def rewind(self) -> bool:
        with self._lock:
            self._clear_hal_tool_changed()
            self._call(self.cmd.abort)
            if self._ngc_path and self._ensure_mode(_lcnc.MODE_AUTO):
                opened = self._call(self.cmd.program_open, self._ngc_path, wait=True, timeout=2.0)
                if opened:
                    self._notify_axis_open(self._ngc_path)
                return opened
            return True

    def run_mdi(self, text: str) -> tuple[bool, str]:
        with self._lock:
            cmd_txt = text.strip()
            if not cmd_txt:
                return False, "Empty MDI command"
            active_units = "inch"
            cur_tool = 0
            cur_feed = 0.0
            pos_work: tuple[float, float, float] | None = None
            with self._stat_lock:
                try:
                    self.stat.poll()
                    active_units = "mm" if getattr(self.stat, "program_units", 1) == 2 else "inch"
                    cur_tool = int(getattr(self.stat, "tool_in_spindle", 0) or 0)
                    settings = getattr(self.stat, "settings", None) or ()
                    if len(settings) > 1 and settings[1]:
                        cur_feed = float(settings[1])
                    actual = getattr(self.stat, "actual_position", None)
                    if actual is not None and len(actual) >= 3:
                        g5x = getattr(self.stat, "g5x_offset", (0.0, 0.0, 0.0))
                        g92 = getattr(self.stat, "g92_offset", (0.0, 0.0, 0.0))
                        tool_off = getattr(self.stat, "tool_offset", (0.0, 0.0, 0.0))
                        px = float(actual[0]) - float(g5x[0]) - float(g92[0]) - float(tool_off[0])
                        py = float(actual[1]) - float(g5x[1]) - float(g92[1]) - float(tool_off[1])
                        pz = float(actual[2]) - float(g5x[2]) - float(g92[2]) - float(tool_off[2])
                        prog_mm = (active_units == "mm")
                        if prog_mm != self.ini_is_metric:
                            scale = 25.4 if prog_mm else (1.0 / 25.4)
                            px *= scale
                            py *= scale
                            pz *= scale
                        pos_work = (px, py, pz)
                except Exception:
                    pass
                extra_off = self._loaded_extra_offsets

            exec_lines, trans_err = translate_mdi_dp_block(
                cmd_txt,
                units=active_units,
                pos_work=pos_work,
                tool=cur_tool,
                feed=cur_feed,
                extra_offsets=extra_off,
            )
            if trans_err:
                self._record_error(trans_err)
                return False, trans_err
            if not exec_lines:
                return False, "Empty MDI command"

            if not self._ensure_mode(_lcnc.MODE_MDI):
                return False, "Cannot enter MDI mode (enable machine & clear E-stop)"
            prior_motion = False
            for ln in exec_lines:
                upper_ln = ln.upper()
                is_fast_setup = bool(
                    re.match(r"^(?:G0*(?:10|1[789]|20|21|43|49|5[4-9]|7[01]|9[012](?:\.1)?))\b", upper_ln)
                    and not re.search(r"\bG0*[0-3](?!\.)\b", upper_ln)
                    and not re.match(r"^O<", upper_ln)
                    and (
                        re.match(r"^G0*(?:10|92)\b", upper_ln)
                        or not re.search(r"[XYZ]", upper_ln)
                    )
                )
                should_wait = bool(is_fast_setup and not prior_motion)
                if not is_fast_setup:
                    prior_motion = True
                if not self._call(self.cmd.mdi, ln, wait=should_wait, timeout=2.0):
                    errs = self._recent_errors(1)
                    return False, (errs[-1] if errs else f"MDI failed: {ln}")
            return True, f"MDI: {'; '.join(exec_lines)}"

    def load_program_text(
        self,
        text: str,
        name: str = "COM1.DP",
        *,
        units: str = "inch",
        extra_offsets: dict[int, tuple[float, float, float]] | None = None,
    ) -> tuple[bool, str]:
        with self._lock:
            self._load_gen += 1
            prev_snapshot = (
                dict(self._dp_source_map),
                self._is_dp_source,
                self._program_title,
                self._source_text,
                list(self._source_lines),
                self._gcode_text,
                self._ngc_path,
                list(self._segments),
                self._program_version,
                self._program_units_hint,
                self._program_initial_units_hint,
                self._loaded_extra_offsets,
            )
            clean_nm = Path(name).name or "COM1.DP"
            target_stem = Path(clean_nm).stem or "program"
            target_ngc = self.work_dir / f"{target_stem}.ngc"
            target_dp = self.work_dir / f"{target_stem}.dp"
            prev_ngc_bytes: bytes | None = None
            prev_dp_bytes: bytes | None = None
            try:
                if target_ngc.is_file():
                    prev_ngc_bytes = target_ngc.read_bytes()
            except OSError:
                prev_ngc_bytes = None
            try:
                if target_dp.is_file():
                    prev_dp_bytes = target_dp.read_bytes()
            except OSError:
                prev_dp_bytes = None
            ok, ngc_path, msg, _segs, _lines, _gcode = self._prepare_program(
                text, name=name, units=units, extra_offsets=extra_offsets
            )
            if not ok:
                return False, msg
            if not self._ensure_mode(_lcnc.MODE_AUTO):
                self._pending_program_open = True
                with self._stat_lock:
                    try:
                        self.stat.poll()
                        self._last_opened_file = str(self.stat.file or "")
                        try:
                            self._last_opened_mtime = int(Path(self._last_opened_file).stat().st_mtime_ns) if self._last_opened_file else -1
                        except OSError:
                            self._last_opened_mtime = -1
                    except Exception:
                        pass
                self._notify_axis_open(ngc_path)
                self.last_status_note = f"{msg} (press RESET + HOME to run)"
                return True, self.last_status_note
            opened = self._call(self.cmd.program_open, ngc_path, wait=True, timeout=2.0)
            if opened:
                stat_file = ""
                with self._stat_lock:
                    try:
                        self.stat.poll()
                        stat_file = str(self.stat.file or "")
                    except Exception:
                        stat_file = ""
                if stat_file and os.path.realpath(stat_file) != os.path.realpath(ngc_path):
                    opened = False
            if opened:
                self._pending_program_open = False
                self._last_opened_file = ngc_path
                try:
                    self._last_opened_mtime = int(target_ngc.stat().st_mtime_ns)
                except OSError:
                    self._last_opened_mtime = -1
                self._notify_axis_open(ngc_path)
                self.last_status_note = msg
            else:
                if prev_ngc_bytes is not None:
                    try:
                        target_ngc.write_bytes(prev_ngc_bytes)
                    except OSError:
                        pass
                elif prev_snapshot[6] != str(target_ngc):
                    try:
                        target_ngc.unlink(missing_ok=True)
                    except OSError:
                        pass
                if prev_dp_bytes is not None:
                    try:
                        target_dp.write_bytes(prev_dp_bytes)
                    except OSError:
                        pass
                elif prev_snapshot[6] != str(target_ngc):
                    try:
                        target_dp.unlink(missing_ok=True)
                    except OSError:
                        pass
                (
                    self._dp_source_map,
                    self._is_dp_source,
                    self._program_title,
                    self._source_text,
                    self._source_lines,
                    self._gcode_text,
                    self._ngc_path,
                    self._segments,
                    _old_ver,
                    self._program_units_hint,
                    self._program_initial_units_hint,
                    self._loaded_extra_offsets,
                ) = prev_snapshot
                self._program_version = max(self._program_version, _old_ver) + 1
                errs = self._recent_errors(1)
                self.last_status_note = errs[-1] if errs else "program_open failed"
            return opened, self.last_status_note

    def load_program_file(self, path: str | os.PathLike) -> tuple[bool, str]:
        p = Path(path)
        if not p.is_file():
            return False, f"File not found: {p}"
        try:
            txt = p.read_text(encoding="utf-8", errors="replace")
        except OSError as exc:
            return False, f"Read error: {exc}"
        units, extra = self._resolve_file_translate_args(p)
        return self.load_program_text(txt, name=p.name, units=units, extra_offsets=extra)

    def reload_tool_table(self) -> tuple[bool, str]:
        with self._lock:
            self._tool_tbl_cache = None
            ok = self._call(self.cmd.load_tool_table, wait=True, timeout=1.0)
            errs = self._recent_errors(1)
            return ok, ("Tool table reloaded" if ok else (errs[-1] if errs else "load_tool_table failed"))

    def zero_axis(self, axis_idx: int) -> tuple[bool, str]:
        if axis_idx not in (0, 1, 2):
            return False, f"Invalid axis index: {axis_idx}"
        with self._lock:
            axis_char = ("X", "Y", "Z")[axis_idx]
            with self._stat_lock:
                self.stat.poll()
                p_idx = max(1, min(9, int(self.stat.g5x_index or 1)))
            return self.run_mdi(f"G10 L20 P{p_idx} {axis_char}0")

    def select_wcs(self, g5x_idx: int) -> tuple[bool, str]:
        idx = max(1, min(9, int(g5x_idx)))
        return self.run_mdi(_WCS_COMMANDS[idx - 1])

    def set_optional_stop(self, on: bool) -> bool:
        with self._lock:
            return self._call(self.cmd.set_optional_stop, int(bool(on)))

    def set_block_delete(self, on: bool) -> bool:
        with self._lock:
            return self._call(self.cmd.set_block_delete, int(bool(on)))


class MockBackend(BaseBackend):
    """In-memory 3-axis simulator backend for `--demo` and unit testing."""

    def __init__(self, ini_path: str | os.PathLike | None = None,
                 program_dir: str | os.PathLike | None = None):
        self._lengths: dict[int, float] = {}
        super().__init__(ini_path=ini_path, program_dir=program_dir)
        self._lock = threading.RLock()
        self._stat_lock = threading.RLock()
        init_u = "mm" if self.ini_is_metric else "inch"
        self._state = MachineState(
            estop=False,
            machine_on=True,
            homed=(True, True, True),
            all_homed=True,
            program_units=init_u,
            active_gcodes=(0, 170, 400, 800, 900, 940, 210 if self.ini_is_metric else 200),
            backend_name="mock",
            connected=True,
            servo_per_s=1000,
        )
        self._jog_vel = [0.0, 0.0, 0.0]
        self._g5x_offsets: dict[int, tuple[float, float, float]] = {i: (0.0, 0.0, 0.0) for i in range(1, 10)}
        self._mdi_incremental: bool = False
        self._mdi_feed: float = 0.0
        self._last_tick = time.monotonic()
        self._run_until = 0.0
        self._mdi_history: list[str] = []
        self._play_seg_idx: int = 0
        self._play_seg_t: float = 0.0
        self._play_ver: int = -1
        self._raw_exec_line: int = 0
        self._play_cache: tuple | None = None
        self._play_stops: list[int] = []         # the lines with an M0

    def _reset_play_state(self) -> None:
        self._play_seg_idx = 0
        self._play_seg_t = 0.0
        self._raw_exec_line = 0
        self._play_ver = self._program_version

    def _get_play_plan(self) -> tuple[list, list[float], dict[int, tuple[int, float, str]]]:
        pver = self._program_version
        cached = self._play_cache
        if cached is not None and cached[0] == pver:
            return cached[1], cached[2], cached[3]
        segs = list(self._segments or [])
        gcode = str(self._gcode_text or "")
        speeds = segment_speeds(segs, gcode, max_linear_ips(self.ini_path)) if segs else []
        line_modals: dict[int, tuple[int, float, str]] = {}
        self._play_stops = []
        cur_t = 0
        pending_t = 0
        cur_rpm = 0.0
        cur_dir = ""
        for ln_no, raw in enumerate(gcode.splitlines(), 1):
            clean = re.sub(r"\([^)]*\)", " ", raw.split(";", 1)[0]).upper()
            if re.search(r"\bM0+(?!\d)", clean):
                self._play_stops.append(ln_no)
            mt = re.search(r"\bT\s*(\d+)", clean)
            if mt:
                pending_t = int(mt.group(1))
            if re.search(r"\bM0*6(?!\d)", clean) and pending_t > 0:
                cur_t = pending_t
            ms = re.search(r"\bS\s*(\d+(?:\.\d*)?|\.\d+)", clean)
            if ms:
                try:
                    cur_rpm = float(ms.group(1))
                except ValueError:
                    pass
            if re.search(r"\bM0*3(?!\d)", clean):
                cur_dir = "CW"
            elif re.search(r"\bM0*4(?!\d)", clean):
                cur_dir = "CCW"
            elif re.search(r"\bM0*(?:5|2|30)(?!\d)", clean):
                cur_dir = "STOP"
            line_modals[ln_no] = (cur_t, cur_rpm, cur_dir)
        self._play_cache = (pver, segs, speeds, line_modals)
        return segs, speeds, line_modals

    def _map_ngc_to_exec_line(self, ngc_line: int) -> int:
        ln = int(ngc_line or 0)
        if self._is_dp_source and self._dp_source_map and ln in self._dp_source_map:
            return int(self._dp_source_map[ln])
        return ln

    def _apply_play_point(
        self,
        wx_in: float,
        wy_in: float,
        wz_in: float,
        seg,
        eff_ips: float,
        line_modals: dict[int, tuple[int, float, str]],
    ) -> None:
        s = self._state
        mach_scale = 25.4 if self.ini_is_metric else 1.0
        s.pos_mach = (
            wx_in * mach_scale + s.g5x_offset[0] + s.tool_offset[0],
            wy_in * mach_scale + s.g5x_offset[1] + s.tool_offset[1],
            wz_in * mach_scale + s.g5x_offset[2] + s.g92_offset[2] + s.tool_offset[2],
        )
        self._update_work()
        s.dtg = (
            (seg.x1 - wx_in) * mach_scale,
            (seg.y1 - wy_in) * mach_scale,
            (seg.z1 - wz_in) * mach_scale,
        )
        s.feed_rate = eff_ips * 60.0 * mach_scale
        ngc_ln = int(seg.line or 0)
        self._raw_exec_line = ngc_ln
        s.exec_line = self._map_ngc_to_exec_line(ngc_ln)
        if line_modals and ngc_ln > 0:
            modal = line_modals.get(ngc_ln)
            if modal is None:
                prev_k = max((k for k in line_modals if k <= ngc_ln), default=0)
                modal = line_modals.get(prev_k)
            if modal is not None:
                t_num, rpm, sdir = modal
                if t_num > 0:
                    s.tool_in_spindle = t_num
                if sdir:
                    s.spindle_dir = sdir
                    s.spindle_rpm = round(rpm * s.spindle_override / 100.0, 1) if sdir in ("CW", "CCW") else 0.0

    def _step(self) -> None:
        now = time.monotonic()
        dt = max(0.0, min(0.1, now - self._last_tick))
        self._last_tick = now
        s = self._state
        scale = s.feed_override / 100.0
        if s.machine_on and not s.estop:
            nx = list(s.pos_mach)
            moved = False
            for i in range(3):
                if abs(self._jog_vel[i]) > 1e-6:
                    nx[i] += self._jog_vel[i] * scale * dt
                    moved = True
            if moved:
                s.pos_mach = (nx[0], nx[1], nx[2])
                self._update_work()
                s.feed_rate = max(abs(v) for v in self._jog_vel) * 60.0 * scale
            elif s.interp_state == "READING":
                if self._play_ver != self._program_version:
                    self._reset_play_state()
                segs, speeds, line_modals = self._get_play_plan()
                if not segs:
                    if now >= self._run_until:
                        s.interp_state = "IDLE"
                        s.exec_line = max(1, len(self._source_lines))
                        s.feed_rate = 0.0
                    else:
                        s.exec_line = min(max(1, len(self._source_lines)), s.exec_line + 1)
                        s.feed_rate = 12.0 * scale
                else:
                    rem_dt = dt
                    scale_m = 25.4 if self.ini_is_metric else 1.0
                    while rem_dt > 1e-7 and self._play_seg_idx < len(segs):
                        seg = segs[self._play_seg_idx]
                        base_ips = speeds[self._play_seg_idx] if self._play_seg_idx < len(speeds) else 1.0
                        ovr = (s.rapid_override if seg.kind == "rapid" else s.feed_override) / 100.0
                        eff_ips = base_ips * max(0.0, ovr)
                        if eff_ips <= 1e-7:
                            wx = seg.x0 + (seg.x1 - seg.x0) * self._play_seg_t
                            wy = seg.y0 + (seg.y1 - seg.y0) * self._play_seg_t
                            wz = seg.z0 + (seg.z1 - seg.z0) * self._play_seg_t
                            self._apply_play_point(wx, wy, wz, seg, 0.0, line_modals)
                            rem_dt = 0.0
                            break
                        length = math.sqrt(
                            (seg.x1 - seg.x0) ** 2 + (seg.y1 - seg.y0) ** 2 + (seg.z1 - seg.z0) ** 2
                        )
                        if length <= 1e-7:
                            self._play_seg_idx += 1
                            self._play_seg_t = 0.0
                            if self._waits_after(seg, segs, line_modals):
                                break
                            continue
                        seg_dur = length / eff_ips
                        rem_seg = (1.0 - self._play_seg_t) * seg_dur
                        if rem_dt >= rem_seg - 1e-7:
                            rem_dt -= rem_seg
                            self._play_seg_idx += 1
                            self._play_seg_t = 0.0
                            if self._waits_after(seg, segs, line_modals):
                                break
                            if self._play_seg_idx < len(segs):
                                nxt = segs[self._play_seg_idx]
                                if self._asks_for(nxt, line_modals):
                                    s.pos_mach = (seg.x1 * scale_m + s.g5x_offset[0], seg.y1 * scale_m + s.g5x_offset[1], seg.z1 * scale_m + s.g5x_offset[2] + s.g92_offset[2] + s.tool_offset[2])
                                    self._update_work()
                                    break
                                self._apply_play_point(nxt.x0, nxt.y0, nxt.z0, nxt, eff_ips, line_modals)
                        else:
                            self._play_seg_t = min(1.0, self._play_seg_t + rem_dt / seg_dur)
                            wx = seg.x0 + (seg.x1 - seg.x0) * self._play_seg_t
                            wy = seg.y0 + (seg.y1 - seg.y0) * self._play_seg_t
                            wz = seg.z0 + (seg.z1 - seg.z0) * self._play_seg_t
                            self._apply_play_point(wx, wy, wz, seg, eff_ips, line_modals)
                            rem_dt = 0.0
                    if self._play_seg_idx >= len(segs):
                        last = segs[-1]
                        self._apply_play_point(last.x1, last.y1, last.z1, last, 0.0, line_modals)
                        s.dtg = (0.0, 0.0, 0.0)
                        s.feed_rate = 0.0
                        s.spindle_rpm = 0.0
                        s.spindle_dir = "STOP"
                        s.interp_state = "IDLE"
                        self._raw_exec_line = 0
            else:
                s.feed_rate = 0.0

    def _update_work(self) -> None:
        s = self._state
        s.pos_work = (
            s.pos_mach[0] - s.g5x_offset[0] - s.tool_offset[0],
            s.pos_mach[1] - s.g5x_offset[1] - s.tool_offset[1],
            s.pos_mach[2] - s.g5x_offset[2] - s.g92_offset[2] - s.tool_offset[2],
        )

    def poll(self) -> MachineState:
        with self._lock:
            self._step()
            s = self._state
            raw_exec_line = self._raw_exec_line if self._raw_exec_line > 0 else s.exec_line
            if self._raw_exec_line <= 0 and self._is_dp_source and self._dp_source_map and s.exec_line > 0:
                raw_exec_line = max(
                    (ngc_ln for ngc_ln, dp_ln in self._dp_source_map.items() if dp_ln == s.exec_line),
                    default=s.exec_line,
                )
            return MachineState(
                estop=s.estop,
                machine_on=s.machine_on,
                homed=s.homed,
                all_homed=all(s.homed),
                pos_work=s.pos_work,
                pos_mach=s.pos_mach,
                dtg=s.dtg,
                feed_rate=s.feed_rate,
                feed_override=s.feed_override,
                spindle_override=s.spindle_override,
                rapid_override=s.rapid_override,
                spindle_rpm=s.spindle_rpm,
                spindle_dir=s.spindle_dir,
                spindle_brake=s.spindle_brake,
                spindle_selector=s.spindle_selector,
                coolant_flood=s.coolant_flood,
                coolant_mist=s.coolant_mist,
                coolant_selector=s.coolant_selector,
                task_mode=s.task_mode,
                interp_state=s.interp_state,
                paused=s.paused,
                exec_line=s.exec_line,
                program_file=self._program_title,
                tool_in_spindle=s.tool_in_spindle,
                tool_change=s.tool_change,
                tool_change_number=s.tool_change_number,
                g5x_index=s.g5x_index,
                g5x_offset=s.g5x_offset,
                tool_offset=s.tool_offset,
                overtravel=s.overtravel,
                optional_stop=s.optional_stop,
                block_delete=s.block_delete,
                active_gcodes=s.active_gcodes,
                errors=self._recent_errors(8),
                backend_name="mock",
                connected=True,
                servo_per_s=1000,
                program_units=s.program_units,
                raw_exec_line=raw_exec_line,
                g92_offset=s.g92_offset,
            )

    def set_estop(self, on: bool) -> bool:
        with self._lock:
            self._state.estop = bool(on)
            if on:
                self._state.machine_on = False
                self._jog_vel = [0.0, 0.0, 0.0]
                self._state.interp_state = "IDLE"
                self._state.tool_change = False
                self._state.tool_change_number = 0
                self._state.spindle_dir = "STOP"
                self._state.spindle_rpm = 0.0
                self._state.spindle_selector = "AUTO"
                self._state.spindle_brake = "AUTO"
                self._state.coolant_selector = "AUTO"
                self._state.coolant_flood = False
                self._state.coolant_mist = False
                self._state.dtg = (0.0, 0.0, 0.0)
                self._state.feed_rate = 0.0
                self._reset_play_state()
            return True

    def machine_on(self, enable: bool = True) -> bool:
        with self._lock:
            if enable and self._state.estop:
                self._state.estop = False
            self._state.machine_on = bool(enable)
            return True

    def reset(self) -> bool:
        with self._lock:
            self._jog_vel = [0.0, 0.0, 0.0]
            self._state.interp_state = "IDLE"
            self._state.paused = False
            self._state.tool_change = False
            self._state.tool_change_number = 0
            self._state.overtravel = ""
            self._state.dtg = (0.0, 0.0, 0.0)
            self._state.feed_rate = 0.0
            self._reset_play_state()
            self.clear_errors()
            return True

    def home_axis(self, axis_idx: int) -> bool:
        with self._lock:
            if not self._state.machine_on or self._state.estop:
                self._record_error("Cannot home: Machine OFF or E-STOP")
                return False
            h = list(self._state.homed)
            h[axis_idx] = True
            self._state.homed = (h[0], h[1], h[2])
            self._state.all_homed = all(self._state.homed)
            m = list(self._state.pos_mach)
            m[axis_idx] = 0.0
            self._state.pos_mach = (m[0], m[1], m[2])
            self._update_work()
            return True

    def home_all(self) -> bool:
        with self._lock:
            if not self._state.machine_on or self._state.estop:
                self._record_error("Cannot home: Machine OFF or E-STOP")
                return False
            self._state.homed = (True, True, True)
            self._state.all_homed = True
            self._state.pos_mach = (0.0, 0.0, 0.0)
            self._update_work()
            return True

    def jog_continuous(self, axis_idx: int, direction: int, vel_ips: float = 0.5) -> bool:
        with self._lock:
            if not self._state.machine_on or self._state.estop:
                self._record_error("Cannot jog: Machine OFF or E-STOP")
                return False
            self._state.task_mode = "MANUAL"
            self._jog_vel[axis_idx] = float(direction) * abs(vel_ips)
            return True

    def jog_stop(self, axis_idx: int) -> bool:
        with self._lock:
            self._step()
            self._jog_vel[axis_idx] = 0.0
            return True

    def jog_increment(self, axis_idx: int, distance: float, vel_ips: float = 0.5) -> bool:
        with self._lock:
            if not self._state.machine_on or self._state.estop:
                self._record_error("Cannot jog: Machine OFF or E-STOP")
                return False
            self._state.task_mode = "MANUAL"
            m = list(self._state.pos_mach)
            m[axis_idx] += float(distance)
            self._state.pos_mach = (m[0], m[1], m[2])
            self._update_work()
            return True

    def set_feed_override(self, pct: int) -> bool:
        with self._lock:
            self._state.feed_override = max(0, min(150, int(pct)))
            return True

    def set_spindle_override(self, pct: int) -> bool:
        with self._lock:
            self._state.spindle_override = max(50, min(120, int(pct)))
            return True

    def set_rapid_override(self, pct: int) -> bool:
        with self._lock:
            self._state.rapid_override = max(0, min(100, int(pct)))
            return True

    def set_spindle(self, selector: str | None = None, brake: str | None = None) -> bool:
        with self._lock:
            if not self._state.machine_on or self._state.estop:
                return False
            if selector is not None:
                sel = selector.upper()
                self._state.spindle_selector = sel
                if sel == "CW":
                    self._state.spindle_dir = "CW"
                    self._state.spindle_rpm = round(1200.0 * self._state.spindle_override / 100.0)
                elif sel == "CCW":
                    self._state.spindle_dir = "CCW"
                    self._state.spindle_rpm = round(1200.0 * self._state.spindle_override / 100.0)
                elif sel == "OFF":
                    self._state.spindle_dir = "STOP"
                    self._state.spindle_rpm = 0.0
            if brake is not None:
                self._state.spindle_brake = brake.upper()
            return True

    def set_coolant(self, selector: str) -> bool:
        with self._lock:
            if not self._state.machine_on or self._state.estop:
                return False
            sel = selector.upper()
            self._state.coolant_selector = sel
            if sel == "MAN":
                self._state.coolant_flood = True
            elif sel == "OFF":
                self._state.coolant_flood = False
                self._state.coolant_mist = False
                self._state.dtg = (0.0, 0.0, 0.0)
                self._state.feed_rate = 0.0
                self._reset_play_state()
            return True

    def request_tool_change(self, tool_num: int) -> None:
        """Put the mock machine into an M06 wait-for-CYCLE-START tool change."""
        with self._lock:
            self._state.task_mode = "AUTO"
            self._state.tool_change = True
            self._state.tool_change_number = int(tool_num)
            self._state.interp_state = "WAITING"
            self._state.paused = False
            self._state.spindle_dir = "STOP"
            self._state.spindle_rpm = 0.0

    def tool_in(self, tool: int, row: int) -> tuple[bool, str]:
        with self._lock:
            for n in {int(tool), int(row)} - {0}:
                if n not in [int(e.tool) for e in self.read_tool_table()]:
                    return False, f"T{n} is not in the tool table"
            self._state.tool_in_spindle = int(tool)
            return self.run_mdi(f"G43 H{row}" if row else "G49")

    def shift_z(self, z: float) -> tuple[bool, str]:
        with self._lock:
            if not self._state.machine_on or self._state.estop:
                return False, "Machine OFF or E-STOP"
            self._state.g92_offset = (0.0, 0.0, float(z))
            self._update_work()
            return True, ""

    def coolant_off(self) -> None:
        self._state.coolant_flood = self._state.coolant_mist = False

    def set_tool_length(self, row: int, at: float) -> tuple[bool, str]:
        with self._lock:
            s = self._state
            self._lengths = {**self._lengths, int(row): s.pos_mach[2] - s.g5x_offset[2] - float(at)}
            return self.run_mdi(f"G43 H{row}")

    def set_table_length(self, row: int, z: float) -> tuple[bool, str]:
        with self._lock:
            self._lengths = {**self._lengths, int(row): float(z)}
            return self.run_mdi(f"G43 H{row}")

    def read_tool_table(self) -> list[ToolEntry]:
        rows = super().read_tool_table()         # lengths touched off here are not written to the table's file
        return [dataclasses.replace(e, z_offset=self._lengths[int(e.tool)]) if int(e.tool) in self._lengths else e for e in rows]

    def reload_tool_table(self) -> tuple[bool, str]:
        self._lengths = {}
        return super().reload_tool_table()

    def _waits_after(self, seg, segs, line_modals) -> bool:
        """An M0 between this move and the next one: the machine stands still until CYCLE START. Like the question for a
        tool only where somebody practises (ask_tools)."""
        if not self.ask_tools or self._play_seg_idx >= len(segs):
            return False
        if not any(int(seg.line or 0) < n < int(segs[self._play_seg_idx].line or 0) for n in self._play_stops):
            return False
        self._apply_play_point(seg.x1, seg.y1, seg.z1, seg, 0.0, line_modals)
        self._state.dtg = (0.0, 0.0, 0.0)
        self._state.feed_rate = 0.0
        self._state.spindle_dir = "STOP"
        self._state.spindle_rpm = 0.0
        self._state.paused = True
        self._state.interp_state = "PAUSED"
        return True

    def _asks_for(self, seg, line_modals) -> bool:
        """Stop for the tool of this move if another one is in."""
        t = (line_modals.get(int(seg.line or 0)) or (0,))[0]
        if not self.ask_tools or not t or t == self._state.tool_in_spindle:
            return False
        self.request_tool_change(t)
        return True

    def confirm_tool_change(self) -> bool:
        with self._lock:
            if not self._state.tool_change:
                return False
            self._state.tool_in_spindle = self._state.tool_change_number
            self._state.tool_change = False
            self._state.tool_change_number = 0
            self._state.interp_state = "READING"
            self._state.paused = False
            self._last_tick = time.monotonic()
            self._run_until = time.monotonic() + 1.5
            self.last_status_note = f"Tool T{self._state.tool_in_spindle} confirmed (CYCLE START)"
            return True

    def cycle_start(self, single_block: bool = False) -> bool:
        with self._lock:
            if not self._state.machine_on or self._state.estop:
                self._record_error("Cannot run cycle: Machine OFF or E-STOP")
                return False
            if self._state.tool_change:
                return self.confirm_tool_change()
            self._state.task_mode = "AUTO"
            if not self._source_lines:
                self._record_error("Cannot run cycle: no program loaded")
                return False
            if self._play_ver != self._program_version:
                self._reset_play_state()
            segs, _speeds, line_modals = self._get_play_plan()
            if not segs:
                if self._state.paused:
                    if single_block:
                        self._state.exec_line = min(max(1, len(self._source_lines)), self._state.exec_line + 1)
                        self._state.interp_state = "PAUSED"
                        self._state.paused = True
                        return True
                    self._state.paused = False
                    self._state.interp_state = "READING"
                    self._run_until = time.monotonic() + 1.5
                    return True
                if single_block:
                    self._state.exec_line = min(max(1, len(self._source_lines)), self._state.exec_line + 1)
                    self._state.interp_state = "PAUSED"
                    self._state.paused = True
                    return True
                self._state.interp_state = "READING"
                self._state.paused = False
                self._state.exec_line = 1
                self._run_until = time.monotonic() + 2.0
                return True

            rest, self._rest = self._rest, None
            if not self._state.paused or self._play_seg_idx >= len(segs):
                self.run_from = rest[0] if rest else 0
                self._play_seg_idx = next((i for i, q in enumerate(segs) if int(q.line or 0) >= self.run_from), 0)
                self._play_seg_t = 0.0
                if self._asks_for(segs[self._play_seg_idx], line_modals):
                    return True
            if single_block:
                idx = min(self._play_seg_idx, len(segs) - 1)
                cur_line = segs[idx].line
                while idx + 1 < len(segs) and segs[idx + 1].line == cur_line:
                    idx += 1
                seg = segs[idx]
                self._apply_play_point(seg.x1, seg.y1, seg.z1, seg, 0.0, line_modals)
                self._state.dtg = (0.0, 0.0, 0.0)
                self._play_seg_idx = idx + 1
                self._play_seg_t = 0.0
                self._state.paused = True
                self._state.interp_state = "PAUSED"
                return True

            if self._asks_for(segs[self._play_seg_idx], line_modals):         # (after an M0)
                return True
            self._state.paused = False
            self._state.interp_state = "READING"
            self._last_tick = time.monotonic()
            seg = segs[self._play_seg_idx]
            wx = seg.x0 + (seg.x1 - seg.x0) * self._play_seg_t
            wy = seg.y0 + (seg.y1 - seg.y0) * self._play_seg_t
            wz = seg.z0 + (seg.z1 - seg.z0) * self._play_seg_t
            self._apply_play_point(wx, wy, wz, seg, 0.0, line_modals)
            return True

    def motion_stop(self) -> bool:
        with self._lock:
            self._jog_vel = [0.0, 0.0, 0.0]
            if self._state.interp_state == "READING":
                self._state.paused = True
                self._state.interp_state = "PAUSED"
                self._state.feed_rate = 0.0
            return True

    def rewind(self) -> bool:
        with self._lock:
            self._state.exec_line = 0
            self._state.paused = False
            self._state.tool_change = False
            self._state.tool_change_number = 0
            self._state.interp_state = "IDLE"
            self._state.dtg = (0.0, 0.0, 0.0)
            self._state.feed_rate = 0.0
            self._state.spindle_rpm = 0.0
            self._state.spindle_dir = "STOP"
            self._reset_play_state()
            return True

    def _prog_to_mach_scale(self) -> float:
        prog_mm = (self._state.program_units == "mm")
        if prog_mm == self.ini_is_metric:
            return 1.0
        return (1.0 / 25.4) if prog_mm else 25.4

    def _set_program_units(self, units: str) -> None:
        prev = self._state.program_units
        u = "mm" if str(units).lower() == "mm" else "inch"
        if u != prev and self._mdi_feed > 0.0:
            self._mdi_feed = self._mdi_feed * 25.4 if u == "mm" else self._mdi_feed / 25.4
        self._state.program_units = u
        g_unit = 210 if u == "mm" else 200
        kept = [g for g in self._state.active_gcodes if g not in (200, 210)]
        kept.append(g_unit)
        self._state.active_gcodes = tuple(kept)

    def _exec_mock_subroutine(self, sub_line: str) -> None:
        scale_p2m = self._prog_to_mach_scale()
        pw = self._state.pos_work
        x0, y0, z0 = pw[0] / scale_p2m, pw[1] / scale_p2m, pw[2] / scale_p2m
        u_cmd = "G21" if self._state.program_units == "mm" else "G20"
        t_in = max(0, int(self._state.tool_in_spindle or 0))
        t_cmd = f"T{t_in} M6" if t_in > 0 else ""
        td_scale = (1.0 / 25.4) if self.ini_is_metric else 1.0
        td_map = {e.tool: float(e.diameter) * td_scale for e in self.read_tool_table() if e.diameter > 0}
        prog_lines = [u_cmd, "G90 G17 G91.1"]
        if t_cmd:
            prog_lines.append(t_cmd)
        prog_lines.append(f"G0 X{x0:.6f} Y{y0:.6f} Z{z0:.6f}")
        prog_lines.append(sub_line)
        segs = parse_gcode_segments("\n".join(prog_lines), tool_diameters=td_map)
        if not segs:
            return
        ex_in, ey_in, ez_in = segs[-1].x1, segs[-1].y1, segs[-1].z1
        mach_scale = 25.4 if self.ini_is_metric else 1.0
        self._state.pos_mach = (
            ex_in * mach_scale + self._state.g5x_offset[0] + self._state.tool_offset[0],
            ey_in * mach_scale + self._state.g5x_offset[1] + self._state.tool_offset[1],
            ez_in * mach_scale + self._state.g5x_offset[2] + self._state.tool_offset[2],
        )
        self._update_work()

    def run_mdi(self, text: str) -> tuple[bool, str]:
        with self._lock:
            if not self._state.machine_on or self._state.estop:
                return False, "Machine OFF or E-STOP"
            raw_txt = text.strip()
            if not raw_txt:
                return False, "Empty MDI command"
            scale_p2m = self._prog_to_mach_scale()
            pw = self._state.pos_work
            cur_pos_prog = (pw[0] / scale_p2m, pw[1] / scale_p2m, pw[2] / scale_p2m)
            exec_lines, trans_err = translate_mdi_dp_block(
                raw_txt,
                units=self._state.program_units,
                pos_work=cur_pos_prog,
                tool=self._state.tool_in_spindle,
                feed=self._mdi_feed,
            )
            if trans_err:
                self._record_error(trans_err)
                return False, trans_err
            if not exec_lines:
                return False, "Empty MDI command"

            self._state.task_mode = "MDI"
            norm_exec: list[str] = []
            for raw_cmd in exec_lines:
                is_sub = bool(re.match(r"^\s*o<", raw_cmd, re.IGNORECASE))
                cmd_txt = raw_cmd.strip() if is_sub else raw_cmd.strip().upper()
                norm_exec.append(cmd_txt)
                self._mdi_history.append(cmd_txt)
                if is_sub and re.match(r"^\s*o<dp_[a-z0-9_]+>\s*call\b", cmd_txt, re.IGNORECASE):
                    self._exec_mock_subroutine(cmd_txt)
                    continue
                no_cmt = re.sub(r"\([^)]*\)", " ", cmd_txt.upper()).split(";", 1)[0]
                code_txt = re.sub(r"\bO<[^>]+>(?:\s*CALL\b)?", " ", no_cmt)
                if re.search(r"\bG0*(?:20|70)\b", code_txt):
                    self._set_program_units("inch")
                elif re.search(r"\bG0*(?:21|71)\b", code_txt):
                    self._set_program_units("mm")
                if re.search(r"\bG0*90(?!\.)\b", code_txt):
                    self._mdi_incremental = False
                elif re.search(r"\bG0*91(?!\.)\b", code_txt):
                    self._mdi_incremental = True
                m_feed = re.search(r"F(\d+(?:\.\d*)?|\.\d+)", code_txt)
                if m_feed:
                    self._mdi_feed = float(m_feed.group(1))
                # Minimal realistic parser for G0/G1/X/Y/Z/S/M/T/G10/G53/G54..G59/G91/G92
                m_tool = re.search(r"T(\d+)", code_txt)
                if m_tool:
                    self._state.tool_in_spindle = int(m_tool.group(1))
                if re.search(r"\bG0*49\b", code_txt):
                    self._state.tool_offset = (0.0, 0.0, 0.0)
                    self._update_work()
                elif re.search(r"\bG0*43\b", code_txt):
                    m_h = re.search(r"\bH(\d+)\b", code_txt)
                    h_num = int(m_h.group(1)) if m_h else self._state.tool_in_spindle
                    z_off = 0.0
                    for entry in self.read_tool_table():
                        if entry.tool == h_num:
                            z_off = float(entry.z_offset)
                            break
                    self._state.tool_offset = (0.0, 0.0, z_off)
                    self._update_work()
                m_rpm = re.search(r"S(\d+(?:\.\d*)?|\.\d+)", code_txt)
                if m_rpm:
                    self._state.spindle_rpm = float(m_rpm.group(1))
                if re.search(r"\bM0?3\b", code_txt):
                    self._state.spindle_dir = "CW"
                elif re.search(r"\bM0?4\b", code_txt):
                    self._state.spindle_dir = "CCW"
                elif re.search(r"\bM0?5\b", code_txt):
                    self._state.spindle_dir = "STOP"
                    self._state.spindle_rpm = 0.0
                for idx, w in enumerate(_WCS_COMMANDS, start=1):
                    if re.search(rf"\b{re.escape(w)}(?![\d.])", code_txt):
                        self._state.g5x_index = idx
                        self._state.g5x_offset = self._g5x_offsets[idx]
                        self._update_work()
                if re.search(r"\bG0*10\b", code_txt):
                    m_l = re.search(r"\bL(20|2)\b", code_txt)
                    if m_l:
                        l_mode = m_l.group(1)
                        m_p = re.search(r"\bP(\d+)\b", code_txt)
                        raw_p = int(m_p.group(1)) if m_p else 0
                        p_idx = self._state.g5x_index if raw_p == 0 else max(1, min(9, raw_p))
                        off = list(self._g5x_offsets[p_idx])
                        scale = self._prog_to_mach_scale()
                        for ax_i, ax_ch in ((0, "X"), (1, "Y"), (2, "Z")):
                            m_ax = re.search(rf"{ax_ch}([+-]?(?:\d+(?:\.\d*)?|\.\d+))", code_txt)
                            if m_ax:
                                val = float(m_ax.group(1)) * scale
                                off[ax_i] = (self._state.pos_mach[ax_i] - val) if l_mode == "20" else val
                        self._g5x_offsets[p_idx] = (off[0], off[1], off[2])
                        if p_idx == self._state.g5x_index:
                            self._state.g5x_offset = self._g5x_offsets[p_idx]
                            self._update_work()
                elif re.search(r"\bG0*92(?!\.)", code_txt):
                    p_idx = self._state.g5x_index
                    off = list(self._g5x_offsets[p_idx])
                    scale = self._prog_to_mach_scale()
                    for ax_i, ax_ch in ((0, "X"), (1, "Y"), (2, "Z")):
                        m_ax = re.search(rf"{ax_ch}([+-]?(?:\d+(?:\.\d*)?|\.\d+))", code_txt)
                        if m_ax:
                            val = float(m_ax.group(1)) * scale
                            off[ax_i] = self._state.pos_mach[ax_i] - val
                    self._g5x_offsets[p_idx] = (off[0], off[1], off[2])
                    self._state.g5x_offset = self._g5x_offsets[p_idx]
                    self._update_work()
                else:
                    m_x = re.search(r"X([+-]?(?:\d+(?:\.\d*)?|\.\d+))", code_txt)
                    m_y = re.search(r"Y([+-]?(?:\d+(?:\.\d*)?|\.\d+))", code_txt)
                    m_z = re.search(r"Z([+-]?(?:\d+(?:\.\d*)?|\.\d+))", code_txt)
                    if m_x or m_y or m_z:
                        is_g53 = bool(re.search(r"\bG0*53\b", code_txt))
                        if is_g53:
                            nx, ny, nz = self._state.pos_mach
                        else:
                            nx, ny, nz = self._state.pos_work
                        scale = self._prog_to_mach_scale()
                        if self._mdi_incremental:
                            if m_x:
                                nx += float(m_x.group(1)) * scale
                            if m_y:
                                ny += float(m_y.group(1)) * scale
                            if m_z:
                                nz += float(m_z.group(1)) * scale
                        else:
                            if m_x:
                                nx = float(m_x.group(1)) * scale
                            if m_y:
                                ny = float(m_y.group(1)) * scale
                            if m_z:
                                nz = float(m_z.group(1)) * scale
                        if is_g53:
                            self._state.pos_mach = (nx, ny, nz)
                        else:
                            self._state.pos_mach = (
                                nx + self._state.g5x_offset[0],
                                ny + self._state.g5x_offset[1],
                                nz + self._state.g5x_offset[2],
                            )
                        self._update_work()
            return True, f"MDI: {'; '.join(norm_exec)}"

    def load_program_text(
        self,
        text: str,
        name: str = "COM1.DP",
        *,
        units: str = "inch",
        extra_offsets: dict[int, tuple[float, float, float]] | None = None,
    ) -> tuple[bool, str]:
        with self._lock:
            self._load_gen += 1
            ok, _ngc_path, msg, _segs, _lines, gcode = self._prepare_program(
                text, name=name, units=units, extra_offsets=extra_offsets
            )
            if ok:
                eff_units = _infer_initial_gcode_units(gcode) or ("mm" if str(units).lower() == "mm" else "inch")
                self._set_program_units(eff_units)
                self._state.task_mode = "AUTO"
                self._state.interp_state = "IDLE"
                self._state.paused = False
                self._state.tool_change = False
                self._state.tool_change_number = 0
                self._state.program_file = Path(name).name
                self._state.exec_line = 0
                self.last_status_note = msg
            return ok, msg

    def load_program_file(self, path: str | os.PathLike) -> tuple[bool, str]:
        p = Path(path)
        if not p.is_file():
            return False, f"File not found: {p}"
        try:
            txt = p.read_text(encoding="utf-8", errors="replace")
        except OSError as exc:
            return False, f"Read error: {exc}"
        units, extra = self._resolve_file_translate_args(p)
        return self.load_program_text(txt, name=p.name, units=units, extra_offsets=extra)

    def zero_axis(self, axis_idx: int) -> tuple[bool, str]:
        if axis_idx not in (0, 1, 2):
            return False, f"Invalid axis index: {axis_idx}"
        with self._lock:
            if not self._state.machine_on or self._state.estop:
                return False, "Machine OFF or E-STOP"
            p_idx = max(1, min(9, int(self._state.g5x_index or 1)))
            off = list(self._g5x_offsets[p_idx])
            off[axis_idx] = self._state.pos_mach[axis_idx]
            new_off = (off[0], off[1], off[2])
            self._g5x_offsets[p_idx] = new_off
            self._state.g5x_offset = new_off
            self._update_work()
            axis_char = ("X", "Y", "Z")[axis_idx]
            return True, f"Zeroed {axis_char} work offset"

    def select_wcs(self, g5x_idx: int) -> tuple[bool, str]:
        with self._lock:
            idx = max(1, min(9, int(g5x_idx)))
            self._state.g5x_index = idx
            self._state.g5x_offset = self._g5x_offsets[idx]
            self._update_work()
            return True, f"WCS {_WCS_COMMANDS[idx - 1]} selected"

    def set_optional_stop(self, on: bool) -> bool:
        with self._lock:
            self._state.optional_stop = bool(on)
            return True

    def set_block_delete(self, on: bool) -> bool:
        with self._lock:
            self._state.block_delete = bool(on)
            return True


def make_backend(demo: bool = False, ini_path: str | os.PathLike | None = None,
                 program_dir: str | os.PathLike | None = None) -> BaseBackend:
    if demo:
        return MockBackend(ini_path=ini_path, program_dir=program_dir)
    return LinuxCNCBackend(ini_path=ini_path, program_dir=program_dir)
