"""Local AI & CAM JSON REST bridge + watch-folder inbox for ConvoMill LinuxCNC.

Designed to let AI tools, MCP servers, and CAM post-processors read live machine
telemetry, inspect tool tables, validate `.dp` / `.ngc` programs against machine
soft limits, and stage jobs cleanly in the operator's CAM inbox.

Hard Safety Invariants:
  - NO HTTP endpoint can trigger CYCLE START, enable servos, or clear E-stop.
  - `POST /api/v1/cam/upload` and `POST /api/v1/conversational/build` only load a
    program straight into LinuxCNC if BOTH:
      (a) the caller asks `auto_load: true`, AND
      (b) the operator explicitly enabled `auto_load_safe_cam` on the touchscreen,
          `within_limits` is True, and the interpreter is IDLE.
  - `POST /api/v1/mdi/queue` queues commands for one-tap operator approval on
    the touchscreen unless the operator explicitly enabled `allow_remote_mdi`.
"""
from __future__ import annotations

import configparser
import datetime
import json
import re
import sys
import tempfile
import threading
import time
from dataclasses import asdict, dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Callable

import folders

from console_core import ProgBlock  # noqa: E402
from dp_model import (  # noqa: E402
    Segment,
    build_dp_program,
    validate_dp_program,
)
from dp_to_gcode import Options, translate  # noqa: E402
from gcode_preview import (  # noqa: E402
    parse_dp_sidecar_args,
    parse_gcode_segments,
    segment_in_machine_space,
    segment_in_work_space,
)
from ini_file import ini_value  # noqa: E402
from lcnc_backend import BaseBackend, _looks_like_dp  # noqa: E402

_TOOL_WORD_RE = re.compile(r"(?:^|[^A-Z])T(\d+)", re.IGNORECASE)
DEFAULT_AI_PORT = 8074


def read_axis_limits(ini_path: Path | None) -> dict[str, tuple[float, float]]:
    """Read [AXIS_X/Y/Z] and [JOINT_0/1/2] MIN_LIMIT and MAX_LIMIT from the active LinuxCNC INI, as LinuxCNC reads it."""
    defaults = {"X": (-15.0, 15.0), "Y": (-15.0, 15.0), "Z": (-12.0, 2.0)}
    if not ini_path or not ini_path.is_file():
        return defaults
    k = 25.4 if read_ini_is_metric(ini_path) else 1.0
    out = {a: (lo * k, hi * k) for a, (lo, hi) in defaults.items()}

    def said(section: str, key: str) -> float | None:
        try:
            return float(ini_value(ini_path, section, key).split()[0])
        except (ValueError, IndexError):
            return None

    # LinuxCNC holds to both, the axis' and its motor's
    for n, ax in enumerate("XYZ"):
        lo = [v for s in (f"AXIS_{ax}", f"JOINT_{n}") if (v := said(s, "MIN_LIMIT")) is not None]
        hi = [v for s in (f"AXIS_{ax}", f"JOINT_{n}") if (v := said(s, "MAX_LIMIT")) is not None]
        a, b = max(lo) if lo else out[ax][0], min(hi) if hi else out[ax][1]
        out[ax] = (min(a, b), max(a, b))
    return out


def read_ini_is_metric(ini_path: Path | None) -> bool:
    """Return True if the active LinuxCNC INI uses mm as LINEAR_UNITS."""
    if not ini_path or not ini_path.is_file():
        return False
    try:
        u = ini_value(ini_path, "TRAJ", "LINEAR_UNITS", "inch").lower()
        return u in ("mm", "metric", "millimeter", "millimeters")
    except Exception:
        return False


def read_ini_dev_mode_allowed(ini_path: Path | None) -> bool:
    """Return True if the INI opts in to the AI Dev Mode ([DISPLAY] DEV_MODE_ALLOWED = 1).

    Missing key or missing INI means not allowed: Dev Mode lets the AI edit and reload the GUI,
    so a real-machine config must opt in explicitly (the sim config does).
    """
    if not ini_path or not ini_path.is_file():
        return False
    cp = configparser.ConfigParser(interpolation=None, strict=False)
    try:
        cp.read(ini_path, encoding="utf-8")
        v = cp.get("DISPLAY", "DEV_MODE_ALLOWED", fallback="0").strip().lower()
        return v in ("1", "yes", "true", "on")
    except Exception:
        return False


def _gcode_inch_scale(gcode_text: str) -> float:
    """Return inch multiplier (1/25.4 when G21 metric is active, else 1.0)."""
    if not gcode_text:
        return 1.0
    scale = 1.0
    for line in gcode_text.splitlines():
        clean = re.sub(r"\([^)]*\)", " ", line).split(";", 1)[0].upper()
        for m in re.finditer(r"\bG0*(20|21)\b", clean):
            scale = (1.0 / 25.4) if m.group(1) == "21" else 1.0
    return scale


def _infer_gcode_units(gcode_text: str) -> str | None:
    """Return 'mm' or 'inch' from the first G20/G21 modal word in non-comment G-code."""
    if not gcode_text:
        return None
    for line in gcode_text.splitlines():
        clean = re.sub(r"\([^)]*\)", " ", line).split(";", 1)[0].upper()
        m = re.search(r"\bG0*(20|21)\b", clean)
        if m:
            return "mm" if m.group(1) == "21" else "inch"
    return None


def _evaluate_limit_issues(
    bbox: dict[str, list[float]],
    axis_limits: dict[str, tuple[float, float]],
    g5x_offset: tuple[float, float, float] = (0.0, 0.0, 0.0),
    scale: float = 1.0,
) -> list[tuple[str, str, float, float]]:
    """Return list of (axis, 'min'|'max', mach_val, limit_val) outside soft limits."""
    issues: list[tuple[str, str, float, float]] = []
    for idx, ax in enumerate(("X", "Y", "Z")):
        lo_lim, hi_lim = axis_limits.get(ax, (-15.0, 15.0))
        lo_val, hi_val = bbox[ax.lower()]
        off = float(g5x_offset[idx]) if idx < len(g5x_offset) else 0.0
        lo_mach = lo_val * scale + off
        hi_mach = hi_val * scale + off
        if lo_mach < lo_lim - 1e-4:
            issues.append((ax, "min", lo_mach, lo_lim))
        if hi_mach > hi_lim + 1e-4:
            issues.append((ax, "max", hi_mach, hi_lim))
    return issues


def _compute_limit_details(
    segments: list[Segment],
    axis_limits: dict[str, tuple[float, float]],
    *,
    g5x_offset: tuple[float, float, float] = (0.0, 0.0, 0.0),
    gcode_text: str = "",
    ini_is_metric: bool = False,
) -> tuple[dict[str, list[float]], list[tuple[str, str, float, float]], list[str]]:
    param_sub_warn = False
    for ln in (gcode_text or "").splitlines():
        raw = ln.strip()
        if not raw or raw.startswith(("(", ";", "%")):
            continue
        stripped = re.sub(r"\([^)]*\)", "", raw).split(";", 1)[0]
        if (
            re.search(r"(?<![A-Z])[XYZ]\s*[+-]?(?:#|\d*\[)", stripped, re.I)
            or re.search(r"\bO(?:<(?!dp_)[a-z0-9_]+>|\d+)\s+CALL\b", stripped, re.I)
            or re.search(r"\bO<dp_[^>]+>\s+CALL\b[^\n]*#(?!5410\b)[0-9A-Za-z_<]", stripped, re.I)
        ):
            param_sub_warn = True
            break

    if not segments:
        bbox = {"x": [0.0, 0.0], "y": [0.0, 0.0], "z": [0.0, 0.0]}
        if param_sub_warn:
            return bbox, [], ["UNVERIFIED: PARAMETERIZED/SUBROUTINE MOTION"]
        has_motion_words = any(
            ln.strip() and not ln.strip().startswith(("(", ";", "%"))
            and re.search(r"(?<![A-Z])[XYZ]\s*[+-]?[\d.#\[]", re.sub(r"\([^)]*\)", "", ln).split(";", 1)[0], re.I)
            for ln in (gcode_text or "").splitlines()
        )
        if has_motion_words:
            return bbox, [], ["UNVERIFIED: NO PARSED MOTION SEGMENTS"]
        return bbox, [], []

    already_in = all(getattr(s, "units", "") == "inch" for s in segments)
    seg_to_inch = 1.0 if already_in else _gcode_inch_scale(gcode_text)
    scale = seg_to_inch * (25.4 if ini_is_metric else 1.0)
    off_x = float(g5x_offset[0]) if len(g5x_offset) > 0 else 0.0
    off_y = float(g5x_offset[1]) if len(g5x_offset) > 1 else 0.0
    off_z = float(g5x_offset[2]) if len(g5x_offset) > 2 else 0.0
    if scale > 0 and any(getattr(s, "is_machine", False) for s in segments):
        w_off_seg = (off_x / scale, off_y / scale, off_z / scale)
        wpts = [segment_in_work_space(s, w_off_seg) for s in segments]
        xs = [v for tup in wpts for v in (tup[0], tup[3])]
        ys = [v for tup in wpts for v in (tup[1], tup[4])]
        zs = [v for tup in wpts for v in (tup[2], tup[5])]
    else:
        xs = [s.x0 for s in segments] + [s.x1 for s in segments]
        ys = [s.y0 for s in segments] + [s.y1 for s in segments]
        zs = [s.z0 for s in segments] + [s.z1 for s in segments]
    bbox = {
        "x": [round(min(xs), 4), round(max(xs), 4)],
        "y": [round(min(ys), 4), round(max(ys), 4)],
        "z": [round(min(zs), 4), round(max(zs), 4)],
    }
    mpts = [segment_in_machine_space(s, (off_x, off_y, off_z), scale=scale) for s in segments]
    mxs = [v for tup in mpts for v in (tup[0], tup[3])]
    mys = [v for tup in mpts for v in (tup[1], tup[4])]
    mzs = [v for tup in mpts for v in (tup[2], tup[5])]
    mach_bbox = {"x": [min(mxs), max(mxs)], "y": [min(mys), max(mys)], "z": [min(mzs), max(mzs)]}
    issues = _evaluate_limit_issues(mach_bbox, axis_limits, g5x_offset=(0.0, 0.0, 0.0), scale=1.0)
    warnings = [
        f"{ax} {'min' if kind == 'min' else 'max'} {val:.3f} {'<' if kind == 'min' else '>'} {'MIN_LIMIT' if kind == 'min' else 'MAX_LIMIT'} {lim:.3f}"
        for ax, kind, val, lim in issues
    ]
    if param_sub_warn:
        warnings.append("UNVERIFIED: PARAMETERIZED/SUBROUTINE MOTION")
    return bbox, issues, warnings


def compute_bbox_and_limits(
    segments: list[Segment],
    axis_limits: dict[str, tuple[float, float]],
    *,
    g5x_offset: tuple[float, float, float] = (0.0, 0.0, 0.0),
    gcode_text: str = "",
    ini_is_metric: bool = False,
) -> tuple[dict[str, list[float]], bool, list[str]]:
    """Compute part work-envelope bounding box & flag soft-limit violations."""
    bbox, _issues, warnings = _compute_limit_details(
        segments,
        axis_limits,
        g5x_offset=g5x_offset,
        gcode_text=gcode_text,
        ini_is_metric=ini_is_metric,
    )
    return bbox, (len(warnings) == 0), warnings


def compute_soft_limit_violations(
    segments: list[Segment],
    axis_limits: dict[str, tuple[float, float]],
    *,
    g5x_offset: tuple[float, float, float] = (0.0, 0.0, 0.0),
    gcode_text: str = "",
    wcs_name: str = "G54",
    ini_is_metric: bool = False,
) -> tuple[str, set[str]]:
    """Return (pre-run soft-limit warning banner, violated face keys e.g. 'X_max')."""
    _bbox, issues, warnings = _compute_limit_details(
        segments,
        axis_limits,
        g5x_offset=g5x_offset,
        gcode_text=gcode_text,
        ini_is_metric=ini_is_metric,
    )
    if not warnings:
        return "", set()
    if not issues:
        return warnings[0], set()
    parts: list[str] = []
    axes_bad: list[str] = []
    faces: set[str] = set()
    for ax, kind, val, lim in issues:
        op = "<" if kind == "min" else ">"
        parts.append(f"{ax} {kind} {val:+.2f} {op} {lim:+.2f}")
        if ax not in axes_bad:
            axes_bad.append(ax)
        faces.add(f"{ax}_{kind}")
    return f"SOFT LIMIT: {', '.join(parts)} (touch off {wcs_name} {'/'.join(axes_bad)})", faces


def format_soft_limit_warning(
    segments: list[Segment],
    axis_limits: dict[str, tuple[float, float]],
    *,
    g5x_offset: tuple[float, float, float] = (0.0, 0.0, 0.0),
    gcode_text: str = "",
    wcs_name: str = "G54",
    ini_is_metric: bool = False,
) -> str:
    """Return a concise pre-run soft-limit warning banner, or empty string if clear."""
    return compute_soft_limit_violations(
        segments,
        axis_limits,
        g5x_offset=g5x_offset,
        gcode_text=gcode_text,
        wcs_name=wcs_name,
        ini_is_metric=ini_is_metric,
    )[0]


def extract_tool_numbers(gcode_text: str) -> list[int]:
    tools: list[int] = []
    seen: set[int] = set()
    for line in gcode_text.splitlines():
        clean = re.sub(r"\([^)]*\)", "", line).split(";", 1)[0].strip()
        if not clean:
            continue
        for m in _TOOL_WORD_RE.finditer(clean):
            tnum = int(m.group(1))
            if tnum > 0 and tnum not in seen:
                seen.add(tnum)
                tools.append(tnum)
    return tools


@dataclass
class CamJob:
    job_id: str
    source: str
    name: str
    text: str
    is_dp: bool
    gcode: str
    ngc_path: str
    segments: list[Segment]
    bbox: dict[str, list[float]]
    tools: list[int]
    within_limits: bool
    limit_warnings: list[str]
    created_at: str
    status: str = "STAGED"
    error: str = ""
    units: str = "inch"
    extra_offsets: dict[int, tuple[float, float, float]] | None = None

    def summary_dict(self, include_code: bool = False) -> dict:
        d = {
            "job_id": self.job_id,
            "source": self.source,
            "name": self.name,
            "is_dp": self.is_dp,
            "segment_count": len(self.segments),
            "units": self.units,
            "bbox": self.bbox,
            "bbox_units": "inch",
            "tools": self.tools,
            "within_limits": self.within_limits,
            "limit_warnings": list(self.limit_warnings),
            "created_at": self.created_at,
            "status": self.status,
            "error": self.error,
        }
        if include_code:
            d["text"] = self.text
            d["gcode"] = self.gcode
        return d


@dataclass
class PendingMdi:
    mdi_id: str
    command: str
    source: str
    created_at: str
    status: str = "PENDING"
    note: str = ""


class CamJobInbox:
    """Thread-safe CAM staging inbox, remote MDI queue, and safety policy."""

    def __init__(self, backend: BaseBackend, stage_dir: Path | None = None):
        self.backend = backend
        self.stage_dir = stage_dir or (backend.work_dir / "cam_stage")
        self.stage_dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._exec_lock = threading.Lock()
        self._seq = 0
        self._mdi_seq = 0
        self.jobs: list[CamJob] = []
        self.mdi_queue: list[PendingMdi] = []
        self.api_log: list[str] = []

        # Operator-controlled safety switches (modified on touchscreen)
        self.accept_cam: bool = True
        self.auto_load_safe_cam: bool = False
        self.allow_remote_mdi: bool = False
        self.on_change: Callable[[], None] | None = None

    def set_safety_flag(self, name: str, value: bool) -> None:
        if name not in ("accept_cam", "auto_load_safe_cam", "allow_remote_mdi"):
            raise KeyError(f"Unknown safety flag: {name}")
        with self._lock:
            setattr(self, name, bool(value))

    def safety_flags(self) -> tuple[bool, bool, bool]:
        with self._lock:
            return (bool(self.accept_cam), bool(self.auto_load_safe_cam), bool(self.allow_remote_mdi))

    def _log(self, msg: str) -> None:
        ts = datetime.datetime.now().strftime("%H:%M:%S")
        self.api_log.append(f"{ts} {msg}")
        if len(self.api_log) > 60:
            self.api_log = self.api_log[-60:]

    def _notify(self) -> None:
        cb = self.on_change
        if cb is not None:
            try:
                cb()
            except Exception:
                pass

    def submit_program(
        self,
        text: str,
        name: str = "AI_JOB.DP",
        source: str = "api",
        auto_load: bool = False,
        units: str = "",
        extra_offsets: dict[int, tuple[float, float, float]] | None = None,
    ) -> tuple[bool, CamJob | None, str]:
        with self._lock:
            if not self.accept_cam:
                self._log(f"REJECTED CAM upload '{name}' from {source} (accept_cam=OFF)")
                return False, None, "CAM uploads disabled by operator"
            self._seq += 1
            job_id = f"CAM-{self._seq:04d}"

        raw_name = (name or "AI_JOB.DP").replace("\x00", "")
        clean_name = Path(raw_name).name or "AI_JOB.DP"
        if clean_name in (".", ".."):
            clean_name = "AI_JOB.DP"
        is_dp = clean_name.lower().endswith(".dp") or _looks_like_dp(text)
        gcode = ""
        err_txt = ""
        segs: list[Segment] = []
        norm_units = (units or "").strip().lower()
        inferred_ngc_u = None if (norm_units in ("inch", "mm") or is_dp) else _infer_gcode_units(text)
        dp_units = (
            norm_units
            if norm_units in ("inch", "mm")
            else (inferred_ngc_u if inferred_ngc_u is not None else ("mm" if "metric" in clean_name.lower() else "inch"))
        )

        td_map: dict[int, float] = {}
        try:
            for te in self.backend.read_tool_table():
                if int(te.tool) > 0 and float(te.diameter) > 0.0:
                    td_map[int(te.tool)] = float(te.diameter) / (25.4 if getattr(self.backend, "ini_is_metric", False) else 1.0)
        except Exception:
            td_map = {}

        if is_dp:
            try:
                if extra_offsets:
                    res = translate(
                        text,
                        Options(units=dp_units, name=clean_name, extra_offsets=extra_offsets),
                    )
                else:
                    res = validate_dp_program(text, units=dp_units, name=clean_name)
                if res.ok:
                    gcode = res.gcode
                    segs = parse_gcode_segments(gcode, tool_diameters=td_map or None)
                else:
                    err_txt = "; ".join(str(e) for e in res.errors) or "Translation failed"
            except Exception as exc:
                err_txt = f"Translation error: {exc}"
        else:
            gcode = text if text.endswith("\n") else text + "\n"
            try:
                segs = parse_gcode_segments(gcode, tool_diameters=td_map or None)
            except Exception as exc:
                err_txt = f"G-code parse error: {exc}"

        stem = re.sub(r"[^A-Za-z0-9_.-]", "_", Path(clean_name).stem or job_id).strip(".") or job_id
        ngc_path = self.stage_dir / f"{job_id}_{stem}.ngc"
        if gcode:
            try:
                ngc_path.write_text(gcode, encoding="utf-8")
            except OSError as exc:
                err_txt = f"Staging write error: {exc}"

        limits = read_axis_limits(getattr(self.backend, "ini_path", None))
        ini_metric = read_ini_is_metric(getattr(self.backend, "ini_path", None))
        st_cur = self.backend.poll()
        work_off = (
            st_cur.pos_mach[0] - st_cur.pos_work[0],
            st_cur.pos_mach[1] - st_cur.pos_work[1],
            st_cur.pos_mach[2] - st_cur.pos_work[2],
        )
        bbox, within_limits, warnings = compute_bbox_and_limits(
            segs,
            limits,
            g5x_offset=work_off,
            gcode_text=gcode,
            ini_is_metric=ini_metric,
        )
        tools = extract_tool_numbers(gcode)
        status = "INVALID" if err_txt else ("STAGED" if within_limits else "LIMIT_WARN")

        job = CamJob(
            job_id=job_id,
            source=source,
            name=clean_name,
            text=text,
            is_dp=is_dp,
            gcode=gcode,
            ngc_path=str(ngc_path) if gcode else "",
            segments=segs,
            bbox=bbox,
            tools=tools,
            within_limits=within_limits,
            limit_warnings=warnings,
            created_at=datetime.datetime.now().isoformat(timespec="seconds"),
            status=status,
            error=err_txt,
            units=dp_units,
            extra_offsets=dict(extra_offsets) if extra_offsets else None,
        )

        evicted: list[CamJob] = []
        with self._lock:
            self.jobs.insert(0, job)
            if len(self.jobs) > 40:
                evicted = self.jobs[40:]
                self.jobs = self.jobs[:40]
            msg = f"{job_id} ({clean_name}) {status}"
            if err_txt:
                self._log(f"ERROR {msg}: {err_txt}")
                should_notify = True
            else:
                should_notify = False

        for old_job in evicted:
            if old_job.ngc_path:
                try:
                    Path(old_job.ngc_path).unlink(missing_ok=True)
                except OSError:
                    pass

        if err_txt:
            if should_notify:
                self._notify()
            return False, job, err_txt

        with self._lock:
            do_auto_load = bool(auto_load and self.auto_load_safe_cam and within_limits)
        if do_auto_load:
            with self._exec_lock:
                st = self.backend.poll()
                if st.interp_state == "IDLE":
                    ok_load, load_msg = self.backend.load_program_text(
                        text,
                        name=clean_name,
                        units=(dp_units if is_dp else "inch"),
                        extra_offsets=(dict(extra_offsets) if extra_offsets else None),
                    )
                    with self._lock:
                        if ok_load:
                            job.status = "LOADED"
                            msg = f"{job_id} auto-loaded -> {load_msg}"
                        else:
                            msg = f"{job_id} staged (auto-load failed: {load_msg})"

        with self._lock:
            self._log(f"INBOX {msg} [{source}]")
        self._notify()
        return True, job, msg

    def build_conversational(
        self,
        name: str,
        blocks_data: list[dict],
        source: str = "ai",
        auto_load: bool = False,
        units: str = "",
    ) -> tuple[bool, CamJob | None, str]:
        raw_stem = Path((name or "AIPART").replace("\x00", "")).stem.upper()
        inferred_units = units or ("mm" if "METRIC" in raw_stem else "inch")
        prog_name = re.sub(r"[^A-Z0-9_-]", "", raw_stem)[:8] or "AIPART"
        dp_lines: list[str] = []
        try:
            for idx, item in enumerate(blocks_data):
                if not isinstance(item, dict):
                    raise ValueError(f"Block #{idx + 1} must be a JSON object")
                ev = str(item.get("event", item.get("event_id", "0"))).strip().upper()
                if any(ch in ev for ch in ("\n", "\r", "$")):
                    raise ValueError(f"Invalid characters in event '{ev}'")
                fields_raw = item.get("fields", {})
                if not isinstance(fields_raw, dict):
                    raise ValueError(f"Block #{idx + 1} 'fields' must be a JSON object")
                fields: dict[str, str] = {}
                for k, v in fields_raw.items():
                    if v is None:
                        raise ValueError(f"Field '{k}' must not be null")
                    ks = str(k).strip().upper()
                    vs = str(v).strip()
                    if any(ch in ks for ch in ("\n", "\r", "$")) or any(ch in vs for ch in ("\n", "\r", "$")):
                        raise ValueError(f"Control characters ('\\n', '\\r', '$') are not allowed in field '{ks}'")
                    fields[ks] = vs
                raw_seq = item.get("seq")
                seq = str(raw_seq).strip() if raw_seq is not None and str(raw_seq).strip() else str(idx + 1)
                dp_lines.append(ProgBlock(ev, fields).format(seq))
            dp_text = build_dp_program(prog_name, dp_lines)
        except Exception as exc:
            return False, None, f"Conversational build error: {exc}"
        return self.submit_program(dp_text, name=f"{prog_name}.DP", source=source, auto_load=auto_load, units=inferred_units)

    def get_job(self, job_id: str) -> CamJob | None:
        with self._lock:
            for j in self.jobs:
                if j.job_id == job_id:
                    return j
            return None

    def load_job_to_mill(self, job_id: str) -> tuple[bool, str]:
        with self._exec_lock:
            with self._lock:
                job = self.get_job(job_id)
                if job is None:
                    return False, f"Unknown job {job_id}"
                if job.error:
                    return False, f"Cannot load invalid job: {job.error}"
                j_text, j_name, j_id, j_units = job.text, job.name, job.job_id, job.units
                j_extra = dict(job.extra_offsets) if job.extra_offsets else None
            units = j_units if j_units in ("inch", "mm") else ("mm" if "metric" in j_name.lower() else "inch")
            ok, msg = self.backend.load_program_text(j_text, name=j_name, units=units, extra_offsets=j_extra)
            with self._lock:
                if ok:
                    job.status = "LOADED"
                    self._log(f"OPERATOR loaded {j_id} ({j_name})")
                else:
                    self._log(f"LOAD FAILED {j_id}: {msg}")
        self._notify()
        return ok, msg

    def reject_job(self, job_id: str) -> bool:
        with self._lock:
            job = self.get_job(job_id)
            if job is None:
                return False
            job.status = "REJECTED"
            self._log(f"REJECTED {job.job_id} ({job.name})")
        self._notify()
        return True

    def queue_mdi(self, command: str, source: str = "ai") -> tuple[bool, PendingMdi | None, str]:
        cmd = (command or "").strip()
        if not cmd:
            return False, None, "Empty MDI command"
        if "\n" in cmd or "\r" in cmd:
            return False, None, "Multi-line MDI commands are rejected"
        if len(cmd) > 256:
            return False, None, "MDI command exceeds 256-character limit"
        with self._exec_lock:
            with self._lock:
                allow_remote = bool(self.allow_remote_mdi)
            st_cur = self.backend.poll() if allow_remote else None
            safe_remote = bool(
                allow_remote
                and st_cur is not None
                and not st_cur.estop
                and st_cur.machine_on
                and st_cur.interp_state == "IDLE"
            )
            with self._lock:
                self._mdi_seq += 1
                item = PendingMdi(
                    mdi_id=f"MDI-{self._mdi_seq:04d}",
                    command=cmd,
                    source=source,
                    created_at=datetime.datetime.now().isoformat(timespec="seconds"),
                )
                do_remote = bool(safe_remote)
                if do_remote:
                    item.status = "EXECUTING"
                self.mdi_queue.insert(0, item)
                self.mdi_queue = self.mdi_queue[:30]
                if not do_remote:
                    why = (
                        f"blocked by {st_cur.interp_state}/servo state"
                        if (allow_remote and st_cur is not None)
                        else "needs operator approval"
                    )
                    self._log(f"MDI QUEUED {item.mdi_id} [{source}]: {cmd} ({why})")
            if do_remote:
                ok, note = self.backend.run_mdi(cmd)
                with self._lock:
                    item.status = "EXECUTED" if ok else "ERROR"
                    item.note = note
                    self._log(f"MDI EXEC {item.mdi_id} [{source}]: {cmd} -> {note}")
                self._notify()
                return ok, item, note
        self._notify()
        return True, item, (
            "Queued (cannot execute immediately while machine is busy/disabled)"
            if allow_remote
            else "Queued for operator approval"
        )

    def approve_mdi(self, mdi_id: str) -> tuple[bool, str]:
        with self._exec_lock:
            st_cur = self.backend.poll()
            if st_cur.estop or not st_cur.machine_on or st_cur.interp_state != "IDLE":
                reason = (
                    "Release E-STOP before running MDI"
                    if st_cur.estop
                    else (
                        "Enable servos before running MDI"
                        if not st_cur.machine_on
                        else f"Cannot run MDI while machine is {st_cur.interp_state}"
                    )
                )
                return False, reason
            with self._lock:
                item = next((m for m in self.mdi_queue if m.mdi_id == mdi_id), None)
                if item is None:
                    return False, f"Unknown MDI {mdi_id}"
                if item.status != "PENDING":
                    return False, f"MDI {mdi_id} already {item.status}"
                item.status = "EXECUTING"
                cmd = item.command
            ok, note = self.backend.run_mdi(cmd)
            with self._lock:
                item.status = "EXECUTED" if ok else "ERROR"
                item.note = note
                self._log(f"OPERATOR approved {mdi_id}: {cmd} -> {note}")
        self._notify()
        return ok, note

    def dismiss_mdi(self, mdi_id: str) -> bool:
        found = False
        with self._lock:
            for item in self.mdi_queue:
                if item.mdi_id == mdi_id:
                    item.status = "DISMISSED"
                    self._log(f"DISMISSED {mdi_id}")
                    found = True
                    break
        if found:
            self._notify()
        return found


class AiCamBridge:
    """HTTP JSON server + optional folder watcher feeding CamJobInbox."""

    def __init__(
        self,
        backend: BaseBackend,
        host: str = "127.0.0.1",
        port: int = DEFAULT_AI_PORT,
        watch_dir: str | Path | None = None,
        enable_http: bool = True,
        core=None,
        cad_preview_cb: Callable[[dict | None], None] | None = None,
    ):
        self.backend = backend
        self.host = host
        self.port = int(port)
        self.enable_http = bool(enable_http)
        self.watch_dir = Path(watch_dir).expanduser() if watch_dir else None
        self.inbox = CamJobInbox(backend)
        self.core = core
        self.cad_preview_cb = cad_preview_cb
        self._cad_preview: dict | None = None
        self._cad_lock = threading.Lock()
        self._httpd: ThreadingHTTPServer | None = None
        self._http_thread: threading.Thread | None = None
        self._watch_thread: threading.Thread | None = None
        self._stop = threading.Event()
        self._watch_lock = threading.Lock()
        self._seen_files: dict[Path, tuple[int, int]] = {}

    def set_cad_preview(self, preview: dict | None) -> None:
        with self._cad_lock:
            self._cad_preview = dict(preview) if isinstance(preview, dict) else None
            snap = dict(self._cad_preview) if self._cad_preview is not None else None
        cb = self.cad_preview_cb
        if callable(cb):
            try:
                cb(snap)
            except Exception:
                pass

    def get_cad_preview(self) -> dict | None:
        with self._cad_lock:
            return dict(self._cad_preview) if self._cad_preview is not None else None

    def start(self) -> None:
        if self.enable_http and self.port >= 0 and self._httpd is None:
            bridge = self

            class Handler(BaseHTTPRequestHandler):
                def setup(self) -> None:
                    super().setup()
                    self.request.settimeout(5.0)

                def log_message(self, format, *args):  # noqa: A002
                    return

                def _is_allowed_host(self) -> bool:
                    bind_h = str(bridge.host).strip().lower()
                    if bind_h in ("0.0.0.0", "::"):
                        return True
                    raw_host = (self.headers.get("Host") or "").strip().lower()
                    if not raw_host:
                        return True
                    if raw_host.startswith("["):
                        host_only = raw_host.split("]", 1)[0] + "]"
                    else:
                        host_only = raw_host.rsplit(":", 1)[0]
                    allowed = {"127.0.0.1", "localhost", "::1", "[::1]", bind_h}
                    return host_only in allowed

                def _send_json(self, code: int, obj: object) -> None:
                    data = json.dumps(obj, indent=2).encode("utf-8")
                    try:
                        self.send_response(code)
                        self.send_header("Content-Type", "application/json")
                        self.send_header("Content-Length", str(len(data)))
                        self.end_headers()
                        self.wfile.write(data)
                    except (BrokenPipeError, ConnectionResetError, OSError):
                        pass

                def _read_json(self) -> dict | None:
                    te = (self.headers.get("Transfer-Encoding") or "").strip().lower()
                    if "chunked" in te:
                        self._send_json(411, {"ok": False, "error": "Chunked Transfer-Encoding not supported; send Content-Length"})
                        return None
                    raw_len = self.headers.get("Content-Length")
                    if raw_len is not None:
                        try:
                            length = int(raw_len)
                        except ValueError:
                            self._send_json(400, {"ok": False, "error": "Invalid Content-Length"})
                            return None
                        if length < 0 or length > 10 * 1024 * 1024:
                            self._send_json(413, {"ok": False, "error": "Request body too large"})
                            return None
                    else:
                        length = 0
                    try:
                        raw = self.rfile.read(length) if length > 0 else b"{}"
                    except (TimeoutError, OSError):
                        self._send_json(408, {"ok": False, "error": "Timed out reading request body"})
                        return None
                    try:
                        parsed = json.loads(raw.decode("utf-8"))
                    except Exception:
                        self._send_json(400, {"ok": False, "error": "Invalid JSON body"})
                        return None
                    if not isinstance(parsed, dict):
                        self._send_json(400, {"ok": False, "error": "JSON body must be an object"})
                        return None
                    return parsed

                def _is_cross_site_csrf(self) -> bool:
                    sfs = (self.headers.get("Sec-Fetch-Site") or "").strip().lower()
                    if sfs == "cross-site":
                        return True
                    origin = (self.headers.get("Origin") or "").strip().lower()
                    if origin and not re.match(r"^https?://(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$", origin):
                        return True
                    return False

                def do_GET(self):
                    if not self._is_allowed_host():
                        self._send_json(403, {"ok": False, "error": "Invalid Host header"})
                        return
                    path = self.path.split("?", 1)[0]
                    if path == "/api/v1/health":
                        ac, al, rm = bridge.inbox.safety_flags()
                        self._send_json(200, {
                            "ok": True,
                            "backend": bridge.backend.poll().backend_name,
                            "accept_cam": ac,
                            "auto_load_safe_cam": al,
                            "allow_remote_mdi": rm,
                            "watch_dir": str(bridge.watch_dir) if bridge.watch_dir else None,
                        })
                        return
                    if path in ("/api/v1/state", "/api/v1/status"):
                        st = bridge.backend.poll()
                        d = asdict(st)
                        d["axis_limits"] = read_axis_limits(getattr(bridge.backend, "ini_path", None))
                        self._send_json(200, d)
                        return
                    if path == "/api/v1/tools":
                        tools = [asdict(t) for t in bridge.backend.read_tool_table()]
                        self._send_json(200, {"tools": tools})
                        return
                    if path == "/api/v1/program":
                        info = bridge.backend.program_info()
                        self._send_json(200, {
                            "title": info["title"],
                            "is_dp": info["is_dp"],
                            "lines": info["lines"],
                            "gcode": info["gcode"],
                            "ngc_path": info["ngc_path"],
                            "segment_count": len(info["segments"]),
                        })
                        return
                    if path == "/api/v1/program/blocks":
                        if bridge.core is None:
                            self._send_json(503, {"ok": False, "error": "Conversational core not attached"})
                            return
                        self._send_json(200, bridge.core.program_blocks_snapshot())
                        return
                    if path == "/api/v1/cad/preview":
                        self._send_json(200, {"ok": True, "preview": bridge.get_cad_preview()})
                        return
                    if path == "/api/v1/catalog":
                        cats = [{"name": p.name, "path": str(p)} for p in bridge.backend.list_catalog()]
                        self._send_json(200, {"files": cats})
                        return
                    if path == "/api/v1/inbox":
                        with bridge.inbox._lock:
                            inbox_payload = {
                                "accept_cam": bridge.inbox.accept_cam,
                                "auto_load_safe_cam": bridge.inbox.auto_load_safe_cam,
                                "allow_remote_mdi": bridge.inbox.allow_remote_mdi,
                                "jobs": [j.summary_dict() for j in bridge.inbox.jobs],
                                "mdi_queue": [asdict(m) for m in bridge.inbox.mdi_queue],
                            }
                        self._send_json(200, inbox_payload)
                        return
                    parts = path.split("/")
                    if len(parts) == 5 and parts[:4] == ["", "api", "v1", "inbox"] and parts[4]:
                        jid = parts[4]
                        with bridge.inbox._lock:
                            job = bridge.inbox.get_job(jid)
                            payload_dict = job.summary_dict(include_code=True) if job is not None else None
                        if payload_dict is None:
                            self._send_json(404, {"error": f"Unknown job {jid}"})
                        else:
                            self._send_json(200, payload_dict)
                        return
                    self._send_json(404, {"error": f"Unknown endpoint {path}"})

                def do_POST(self):
                    if not self._is_allowed_host() or self._is_cross_site_csrf():
                        self._send_json(403, {"ok": False, "error": "Cross-origin POST rejected"})
                        return
                    path = self.path.split("?", 1)[0]
                    data = self._read_json()
                    if data is None:
                        return
                    def _opt_str(key: str, default: str = "") -> str | None:
                        val = data.get(key, default)
                        if val is None:
                            return default
                        return val if isinstance(val, str) else None

                    def _opt_bool(key: str, default: bool = False) -> bool | None:
                        val = data.get(key, default)
                        if val is None:
                            return default
                        return val if isinstance(val, bool) else None

                    if path == "/api/v1/cam/upload":
                        text = data.get("text")
                        if not isinstance(text, str) or not text.strip():
                            self._send_json(400, {"ok": False, "error": "Missing non-empty string 'text'"})
                            return
                        name_v = _opt_str("name", "AI_JOB.DP")
                        src_v = _opt_str("source", "api")
                        units_v = _opt_str("units", "")
                        auto_v = _opt_bool("auto_load", False)
                        if None in (name_v, src_v, units_v, auto_v):
                            self._send_json(400, {"ok": False, "error": "Invalid field type in request JSON"})
                            return
                        if units_v.strip().lower() not in ("", "inch", "mm"):
                            self._send_json(400, {"ok": False, "error": "Invalid 'units' (must be 'inch' or 'mm')"})
                            return
                        ok, job, msg = bridge.inbox.submit_program(
                            text=text,
                            name=name_v or "AI_JOB.DP",
                            source=src_v or "api",
                            auto_load=bool(auto_v),
                            units=units_v,
                        )
                        code = 200 if ok else 400
                        self._send_json(code, {
                            "ok": ok,
                            "message": msg,
                            "job": job.summary_dict() if job else None,
                        })
                        return
                    if path == "/api/v1/conversational/build":
                        blocks = data.get("blocks")
                        if not isinstance(blocks, list) or not blocks:
                            self._send_json(400, {"ok": False, "error": "Missing non-empty 'blocks' list"})
                            return
                        name_v = _opt_str("name", "AIPART")
                        src_v = _opt_str("source", "ai")
                        units_v = _opt_str("units", "")
                        auto_v = _opt_bool("auto_load", False)
                        if None in (name_v, src_v, units_v, auto_v):
                            self._send_json(400, {"ok": False, "error": "Invalid field type in request JSON"})
                            return
                        if units_v.strip().lower() not in ("", "inch", "mm"):
                            self._send_json(400, {"ok": False, "error": "Invalid 'units' (must be 'inch' or 'mm')"})
                            return
                        ok, job, msg = bridge.inbox.build_conversational(
                            name=name_v or "AIPART",
                            blocks_data=blocks,
                            source=src_v or "ai",
                            auto_load=bool(auto_v),
                            units=units_v,
                        )
                        code = 200 if ok else 400
                        self._send_json(code, {
                            "ok": ok,
                            "message": msg,
                            "job": job.summary_dict(include_code=True) if job else None,
                        })
                        return
                    if path == "/api/v1/mdi/queue":
                        cmd_v = data.get("command")
                        src_v = _opt_str("source", "ai")
                        if not isinstance(cmd_v, str) or src_v is None:
                            self._send_json(400, {"ok": False, "error": "Invalid 'command' or 'source' type"})
                            return
                        ok, item, msg = bridge.inbox.queue_mdi(
                            command=cmd_v,
                            source=src_v or "ai",
                        )
                        code = 200 if ok else 400
                        self._send_json(code, {
                            "ok": ok,
                            "message": msg,
                            "item": asdict(item) if item else None,
                        })
                        return
                    if path == "/api/v1/program/edit":
                        if bridge.core is None:
                            self._send_json(503, {"ok": False, "error": "Conversational core not attached"})
                            return
                        act_v = _opt_str("action", "")
                        eid_v = _opt_str("event_id", "")
                        if not eid_v:
                            eid_v = _opt_str("event", "")
                        after_v = _opt_str("after_seq", "")
                        target_v = _opt_str("target_seq", "")
                        pname_v = _opt_str("prog_name", "")
                        cmode_v = _opt_str("crt_mode", "")
                        src_v = _opt_str("source", "voice")
                        focus_v = _opt_bool("focus_crt", True)
                        auto_v = _opt_bool("auto_load", True)
                        fields_v = data.get("fields")
                        blocks_v = data.get("blocks")
                        if None in (act_v, eid_v, after_v, target_v, pname_v, cmode_v, src_v, focus_v, auto_v):
                            self._send_json(400, {"ok": False, "error": "Invalid field type in request JSON"})
                            return
                        if fields_v is not None and not isinstance(fields_v, dict):
                            self._send_json(400, {"ok": False, "error": "'fields' must be a JSON object"})
                            return
                        if blocks_v is not None and not isinstance(blocks_v, list):
                            self._send_json(400, {"ok": False, "error": "'blocks' must be a list"})
                            return
                        res_d = bridge.core.apply_program_edit(
                            act_v or "",
                            event_id=eid_v or "",
                            fields=fields_v,
                            after_seq=(after_v or None),
                            target_seq=(target_v or None),
                            blocks=blocks_v,
                            prog_name=(pname_v or None),
                            crt_mode=(cmode_v or None),
                            focus_crt=bool(focus_v),
                            auto_load=bool(auto_v),
                            source=(src_v or "voice"),
                        )
                        if res_d.get("ok"):
                            with bridge.inbox._lock:
                                bridge.inbox._log(f"{(src_v or 'voice').upper()} {res_d.get('message', '')}")
                            bridge.inbox._notify()
                        self._send_json(200 if res_d.get("ok") else 400, res_d)
                        return
                    if path == "/api/v1/program/undo":
                        if bridge.core is None:
                            self._send_json(503, {"ok": False, "error": "Conversational core not attached"})
                            return
                        auto_v = _opt_bool("auto_load", True)
                        if auto_v is None:
                            self._send_json(400, {"ok": False, "error": "Invalid 'auto_load' boolean"})
                            return
                        res_d = bridge.core.undo_program_edit(auto_load=bool(auto_v))
                        if res_d.get("ok"):
                            with bridge.inbox._lock:
                                bridge.inbox._log("VOICE UNDO")
                            bridge.inbox._notify()
                        self._send_json(200 if res_d.get("ok") else 400, res_d)
                        return
                    if path == "/api/v1/cad/preview":
                        clear_v = _opt_bool("clear", False)
                        if clear_v is None:
                            self._send_json(400, {"ok": False, "error": "Invalid 'clear' boolean"})
                            return
                        if clear_v:
                            bridge.set_cad_preview(None)
                            with bridge.inbox._lock:
                                bridge.inbox._log("CAD preview cleared")
                            bridge.inbox._notify()
                            self._send_json(200, {"ok": True, "cleared": True})
                            return
                        name_v = _opt_str("name", "CAD_PART")
                        units_v = _opt_str("units", "inch")
                        edges_raw = data.get("edges", [])
                        if not isinstance(edges_raw, list):
                            self._send_json(400, {"ok": False, "error": "'edges' must be a list"})
                            return
                        clean_edges: list[list[float]] = []
                        for item in edges_raw[:12000]:
                            if isinstance(item, (list, tuple)) and len(item) >= 6:
                                try:
                                    clean_edges.append([float(item[i]) for i in range(6)])
                                except (TypeError, ValueError):
                                    continue
                        preview_obj = {
                            "name": (name_v or "CAD_PART")[:48],
                            "units": "mm" if (units_v or "").lower() == "mm" else "inch",
                            "edges": clean_edges,
                            "stock_bbox": data.get("stock_bbox"),
                            "script": data.get("script") if isinstance(data.get("script"), str) else "",
                            "step_path": _opt_str("step_path", "") or "",
                            "stl_path": _opt_str("stl_path", "") or "",
                            "build123d_executed": bool(data.get("build123d_executed", False)),
                        }
                        bridge.set_cad_preview(preview_obj)
                        with bridge.inbox._lock:
                            bridge.inbox._log(f"CAD preview: {preview_obj['name']} ({len(clean_edges)} edges)")
                        bridge.inbox._notify()
                        self._send_json(200, {"ok": True, "name": preview_obj["name"], "edge_count": len(clean_edges)})
                        return
                    # Explicit refusal on motion-critical actions
                    if path in ("/api/v1/cycle", "/api/v1/start", "/api/v1/servo", "/api/v1/estop", "/api/v1/home", "/api/v1/jog"):
                        self._send_json(403, {
                            "ok": False,
                            "error": "Remote motion start / servo / E-stop / home / jog endpoints are disabled by safety policy",
                        })
                        return
                    self._send_json(404, {"error": f"Unknown endpoint {path}"})

            class _ReuseThreadingHTTPServer(ThreadingHTTPServer):
                allow_reuse_address = True
                daemon_threads = True

            self._httpd = _ReuseThreadingHTTPServer((self.host, self.port), Handler)
            self.port = int(self._httpd.server_address[1])
            self._http_thread = threading.Thread(target=self._httpd.serve_forever, daemon=True)
            self._http_thread.start()

        if self.watch_dir is not None and self._watch_thread is None:
            self.watch_dir.mkdir(parents=True, exist_ok=True)
            self._watch_thread = threading.Thread(target=self._watch_loop, daemon=True)
            self._watch_thread.start()

    def _watch_loop(self) -> None:
        while not self._stop.wait(1.5):
            try:
                self.poll_watch_once()
            except Exception as exc:
                with self.inbox._lock:
                    self.inbox._log(f"WATCH ERR: {exc}")

    def poll_watch_once(self) -> int:
        """Synchronously ingest any unseen files in `watch_dir` (for testing/manual scan)."""
        if self.watch_dir is None or not self.watch_dir.is_dir():
            return 0
        accept_cam, _, _ = self.inbox.safety_flags()
        if not accept_cam:
            return 0
        count = 0
        with self._watch_lock:
            try:
                entries = sorted(self.watch_dir.iterdir())
            except OSError:
                return 0
            present: set[Path] = set()
            for p in entries:
                if p.name.startswith(".") or not p.is_file() or p.suffix.lower() not in (".dp", ".ngc", ".nc", ".tap"):
                    continue
                present.add(p)
                try:
                    st_stat = p.stat()
                    if st_stat.st_size > 2 * 1024 * 1024:
                        continue
                    if p.suffix.lower() == ".dp":
                        args_p = p.with_suffix(".args")
                        try:
                            a_st = args_p.stat()
                            a_sig = (int(a_st.st_mtime_ns), int(a_st.st_size))
                        except OSError:
                            a_sig = (-1, -1)
                    else:
                        a_sig = (-1, -1)
                    sig = (int(st_stat.st_mtime_ns), int(st_stat.st_size), a_sig)
                except OSError:
                    continue
                if self._seen_files.get(p) == sig:
                    continue
                try:
                    txt = p.read_text(encoding="utf-8", errors="replace")
                except OSError:
                    continue
                side_units = ""
                side_extra = None
                if p.suffix.lower() == ".dp":
                    try:
                        side_units, side_extra = parse_dp_sidecar_args(p)
                    except Exception:
                        side_units, side_extra = "", None
                ok, _, msg_sub = self.inbox.submit_program(
                    txt, name=p.name, source="watch-folder", auto_load=False,
                    units=(side_units or ""), extra_offsets=side_extra,
                )
                if ok or "disabled" not in (msg_sub or "").lower():
                    self._seen_files[p] = sig
                if ok:
                    count += 1
            for old_p in [k for k in self._seen_files if k not in present]:
                self._seen_files.pop(old_p, None)
        return count

    def stop(self) -> None:
        self._stop.set()
        if self._httpd is not None:
            self._httpd.shutdown()
            self._httpd.server_close()
            self._httpd = None
        for t in (self._http_thread, self._watch_thread):
            if t is not None and t.is_alive() and t is not threading.current_thread():
                t.join(timeout=1.5)
        self._http_thread = None
        self._watch_thread = None
