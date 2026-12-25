"""Build123D Parametric CAD + Deterministic Feature-to-ConvoMill CAM Engine.

Takes a structured part specification (stock dimensions, origin, material,
features, and tool requests) and:
  1. Resolves requested tools against LinuxCNC's `tool.tbl` (single T-code).
  2. Generates a clean parametric Build123D script (`from build123d import *`).
  3. Runs Build123D in an AST-validated subprocess (exporting `.step`/`.stl` and
     B-Rep wireframe edges) when installed, or falls back smoothly to exact
     analytical 3D wireframe edges so the 3D viewport always renders geometry.
     The model and the program come from one checked list of features (`part_features.py`).
  4. Deterministically compiles verified features into shop-standard (`N1,
     N2, N3...`, single `T<n>`) ConvoMill conversational `.dp` events and
     validates them through `translator/dp_to_gcode`.
"""
from __future__ import annotations

import ast
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

import folders

import part_features  # noqa: E402
from console_core import ProgBlock  # noqa: E402
from dp_model import build_dp_program, validate_dp_program  # noqa: E402


_FRAC_WORDS = {
    "one eighth": 0.125,
    "eighth": 0.125,
    "three sixteenths": 0.1875,
    "quarter": 0.25,
    "one quarter": 0.25,
    "three eighths": 0.375,
    "three-eighths": 0.375,
    "half": 0.5,
    "one half": 0.5,
    "five eighths": 0.625,
    "three quarter": 0.75,
    "three quarters": 0.75,
    "one inch": 1.0,
}

# surface speeds in ft/min for plain HSS tools, feeds as a share of the tool's diameter per turn or tooth, and the
# depth of a pass as a share of it: the page's table (planner/speeds-and-feeds/part_materials.js; test_materials.py holds the two together)
CUTTING = {
    "aluminum": {"drill": 200, "mill": 300, "turn": 0.018, "tooth": 0.008, "deep": 0.5},
    "brass": {"drill": 150, "mill": 200, "turn": 0.016, "tooth": 0.007, "deep": 0.5},
    "steel": {"drill": 80, "mill": 80, "turn": 0.012, "tooth": 0.005, "deep": 0.25},
    "stainless": {"drill": 45, "mill": 50, "turn": 0.010, "tooth": 0.004, "deep": 0.2},
    "plastic": {"drill": 200, "mill": 300, "turn": 0.016, "tooth": 0.010, "deep": 0.75},
    "alloy": {"drill": 50, "mill": 60, "turn": 0.010, "tooth": 0.0045, "deep": 0.22},
    "prehard": {"drill": 35, "mill": 40, "turn": 0.008, "tooth": 0.004, "deep": 0.18},
    "toolsteel": {"drill": 35, "mill": 40, "turn": 0.008, "tooth": 0.004, "deep": 0.18},
    "iron": {"drill": 50, "mill": 60, "turn": 0.012, "tooth": 0.005, "deep": 0.25},
    "bronze": {"drill": 60, "mill": 90, "turn": 0.012, "tooth": 0.005, "deep": 0.3},
    "copper": {"drill": 90, "mill": 100, "turn": 0.012, "tooth": 0.005, "deep": 0.3},
    "titanium": {"drill": 20, "mill": 30, "turn": 0.008, "tooth": 0.003, "deep": 0.15},
    "acrylic": {"drill": 100, "mill": 300, "turn": 0.012, "tooth": 0.012, "deep": 0.5},
    "wood": {"drill": 150, "mill": 450, "turn": 0.016, "tooth": 0.012, "deep": 0.5},
    "board": {"drill": 200, "mill": 450, "turn": 0.016, "tooth": 0.012, "deep": 0.75},
    "composite": {"drill": 60, "mill": 100, "turn": 0.010, "tooth": 0.005, "deep": 0.3},
}
# the same for solid carbide and inserts; "most": the biggest bite of a tooth
CARBIDE = {
    "aluminum": {"drill": 400, "mill": 800, "tooth": 0.010, "most": 0.006},
    "brass": {"drill": 250, "mill": 500, "tooth": 0.009, "most": 0.005},
    "steel": {"drill": 180, "mill": 350, "tooth": 0.006, "most": 0.004},
    "stainless": {"drill": 100, "mill": 200, "tooth": 0.005, "most": 0.0035},
    "plastic": {"drill": 300, "mill": 800, "tooth": 0.012, "most": 0.008},
    "alloy": {"drill": 140, "mill": 250, "tooth": 0.005, "most": 0.0035},
    "prehard": {"drill": 90, "mill": 170, "tooth": 0.004, "most": 0.003},
    "toolsteel": {"drill": 90, "mill": 150, "tooth": 0.004, "most": 0.003},
    "iron": {"drill": 130, "mill": 225, "tooth": 0.006, "most": 0.004},
    "bronze": {"drill": 140, "mill": 225, "tooth": 0.006, "most": 0.004},
    "copper": {"drill": 150, "mill": 225, "tooth": 0.006, "most": 0.004},
    "titanium": {"drill": 50, "mill": 100, "tooth": 0.004, "most": 0.0025},
    "acrylic": {"drill": 150, "mill": 500, "tooth": 0.014, "most": 0.008},
    "wood": {"drill": 250, "mill": 800, "tooth": 0.016, "most": 0.008},
    "board": {"drill": 300, "mill": 800, "tooth": 0.016, "most": 0.008},
    "composite": {"drill": 180, "mill": 250, "tooth": 0.007, "most": 0.003},
}
# cubic inches a minute that one horsepower takes off
POWER = {
    "aluminum": 4, "brass": 2.5, "steel": 1.2, "stainless": 0.9, "plastic": 10, "alloy": 0.8, "prehard": 0.7, "toolsteel": 0.7, "iron": 1.3,
    "bronze": 1, "copper": 0.9, "titanium": 0.6, "acrylic": 10, "wood": 12, "board": 15, "composite": 5,
}
# cut without coolant
DRY = ("iron", "wood", "board", "composite")
# the spindle, as SPINDLE and powerAt() in planner/part_cam.js have it: what is on the motor's plate, the spindle speed where it
# gives all of that, and up to which speed there is a low gear; and how much of it is counted on at the tool
SPINDLE = {"hp": 3, "full": 1500, "low": 0}
SHARE = 0.65
MAX_RPM = 3750                # where the machine's own limit is not given

_ALLOWED_IMPORTS = {
    "build123d", "argparse", "json", "math", "pathlib", "typing", "dataclasses",
}
_DISALLOWED_CALLS = {"eval", "exec", "compile", "__import__", "input"}


def _fmt_num(val: float, decimals: int = 4) -> str:
    v = round(float(val), decimals)
    if abs(v) < 1e-7:
        return "0."
    s = f"{v:.{decimals}f}".rstrip("0")
    if s.endswith("."):
        return s
    return s


def _normalize_tool_list(tools: list[dict] | list[Any] | None) -> list[dict]:
    out: list[dict] = []
    for item in tools or ():
        if isinstance(item, dict):
            tnum = int(item.get("tool", item.get("t", 0)) or 0)
            diam = float(item.get("diameter", item.get("diam", 0.0)) or 0.0)
            zoff = float(item.get("z_offset", item.get("z", 0.0)) or 0.0)
            cmt = str(item.get("comment", ""))
        else:
            tnum = int(getattr(item, "tool", 0) or 0)
            diam = float(getattr(item, "diameter", 0.0) or 0.0)
            zoff = float(getattr(item, "z_offset", 0.0) or 0.0)
            cmt = str(getattr(item, "comment", ""))
        if tnum > 0:
            out.append({"tool": tnum, "diameter": diam, "z_offset": zoff, "comment": cmt})
    return out


def tool_word(number: int) -> str:
    """A tool's number as the conversational T word has it (split_tool() in translator/dp_to_gcode/emit.py)."""
    return str(number) if number <= 99 else f"{number}{number}"


def parse_diameter_from_text(desc: str, units: str = "inch") -> float | None:
    """Extract tool diameter from strings like '3/8 end mill', '0.25 flat', 'quarter inch'."""
    s = (desc or "").strip().lower()
    if not s:
        return None
    frac_m = re.search(r"(\d+)\s*/\s*(\d+)", s)
    if frac_m:
        den = float(frac_m.group(2))
        if den > 0:
            return float(frac_m.group(1)) / den
    for phrase, val in _FRAC_WORDS.items():
        if phrase in s:
            return val
    # Check plain number after skipping 'T3' tool tokens
    cleaned = re.sub(r"\bt\s*\d+\b", " ", s)
    num_m = re.search(r"(\d+(?:\.\d+)?|\.\d+)\s*(mm|in|inch)?", cleaned)
    if num_m:
        val = float(num_m.group(1))
        unit_tok = (num_m.group(2) or "").lower()
        if unit_tok == "mm" and units == "inch":
            return val / 25.4
        return val
    return None


def resolve_tool_for_feature(
    tool_req: Any,
    tools: list[dict] | list[Any] | None,
    *,
    max_diameter: float | None = None,
    units: str = "inch",
) -> tuple[int, float, list[str]]:
    """Resolve explicit tool number or natural description against `tool.tbl`."""
    norm_tools = _normalize_tool_list(tools)
    warnings: list[str] = []
    if not norm_tools:
        tnum = 3
        if isinstance(tool_req, int) and tool_req > 0:
            tnum = tool_req
        elif isinstance(tool_req, str):
            m = re.search(r"t\s*(\d+)", tool_req, re.I)
            if m:
                tnum = int(m.group(1))
        return tnum, 0.25, warnings

    by_num = {t["tool"]: t for t in norm_tools}
    explicit_num: int | None = None
    if isinstance(tool_req, int) and tool_req > 0:
        explicit_num = int(tool_req)
    elif isinstance(tool_req, str):
        m = re.search(r"\bt\s*(\d+)\b", tool_req.strip(), re.I)
        if m:
            explicit_num = int(m.group(1))
        elif tool_req.strip().isdigit():
            explicit_num = int(tool_req.strip())

    if explicit_num is not None:
        if explicit_num in by_num:
            chosen = by_num[explicit_num]
            tnum, diam = chosen["tool"], chosen["diameter"] or 0.25
        else:
            warnings.append(f"T{explicit_num} is not in tool.tbl; assuming 0.25\" diameter")
            tnum, diam = explicit_num, 0.25
    else:
        want_diam = (
            float(tool_req)
            if isinstance(tool_req, float) and tool_req > 0
            else parse_diameter_from_text(str(tool_req or ""), units=units)
        )
        candidates = [t for t in norm_tools if t["diameter"] > 0]
        # of the kind that is asked for, an end mill when nothing is said: a full table has reamers and taps of the same size
        from tool_profile import parse_tool_profile, tool_use
        text = str(tool_req or "").lower()
        want_use = next((u for u, words in (("tap", r"\btap\b"), ("drill", r"drill"), ("chamfer", r"chamfer|countersink"), ("spot", r"spot|cent(?:er|re)")) if re.search(words, text)), "mill")
        kinds = {t["tool"]: tool_use(t["comment"], parse_tool_profile(t["comment"], t["diameter"])["shape"]) for t in candidates}
        same = [t for t in candidates if kinds[t["tool"]] == want_use] or [t for t in candidates if kinds[t["tool"]] == ""]
        candidates = same or candidates
        if max_diameter is not None and max_diameter > 0:
            fitting = [t for t in candidates if t["diameter"] <= max_diameter + 1e-5]
            if fitting:
                candidates = fitting
        if want_diam is not None and candidates:
            chosen = min(candidates, key=lambda t: (abs(t["diameter"] - want_diam), t["tool"]))
            if abs(chosen["diameter"] - want_diam) > 0.02:
                warnings.append(
                    f"Requested ~{want_diam:.3f}\" tool; closest in tool.tbl is T{chosen['tool']} ({chosen['diameter']:.4f}\")"
                )
        elif candidates:
            # Default: 0.25" or next largest fitting tool
            target = 0.25 if max_diameter is None else min(0.5, max_diameter * 0.45)
            chosen = min(candidates, key=lambda t: (abs(t["diameter"] - target), t["tool"]))
        else:
            chosen = norm_tools[0]
        tnum, diam = chosen["tool"], chosen["diameter"] or 0.25

    if max_diameter is not None and max_diameter > 0 and diam > max_diameter + 1e-5:
        raise ValueError(
            f"Tool T{tnum} diameter ({diam:.4f}) exceeds feature size ({max_diameter:.4f}); choose a smaller tool"
        )
    return tnum, diam, warnings


# words first: "6150 steel" and "aluminum bronze" are no aluminum, whatever their numbers or first word look like. "=": steel, and its
# grade says which one. planner/speeds-and-feeds/part_materials.js has the same two lists
_NAMES = (
    ("stainless", r"stainless|\b(?:ss|inox)\b"),
    (None, r"inconel|monel|hastelloy|magnesium|beryll|\bbecu\b|\bc172\b|\bar-? ?[2-6]00f?\b"),
    ("titanium", r"titan|\bti\b|6al"),
    ("iron", r"cast ?-?iron|\bgg+g? ?-?\d|ductile|gr[ae]y iron|meehanite|\ba48\b|\b65-45-12\b"),
    ("bronze", r"bronze|\bc(?:932|954|955|544|510|907|863)(?:00)?\b"),
    ("copper", r"copper|\bc1(?:01|10|45|47)(?:00)?\b"),
    ("brass", r"brass"),
    ("prehard", r"\bpre-? ?hard"),
    (None, r"^(?!.*alum).*(?:\bhardened|\b[4-6]\d ?(?:h?rc)\b|\b(?:h?rc) ?[4-6]\d\b)"),
    ("=", r"steel|\bmild\b|\b[ch]rs\b|chromoly|chrome-? ?mol"),
    ("aluminum", r"alum|\balu?\b|dural|\bmic-?6\b"),
    ("composite", r"\bg-?1[01]\b|fr-?4|fib(?:er|re) ?-?glass|glass ?-?epoxy|carbon ?-?(?:fib|plate|sheet)|\b[cg]frp\b|phenolic"),
    ("board", r"tooling ?-?board|model(?:l)?ing ?-?board|tooling foam|(?:polyurethane|\bpu) (?:foam|board)"),
    ("acrylic", r"acryl(?!on)|plexi|\bpmma\b"),
    ("plastic", r"plastic|delrin|acetal|\bpom\b|nylon|hdpe|uhmw|acrylon|\bpvc\b|\babs\b|poly|peek|ptfe|teflon"),
    ("wood", r"wood|\b[mh]df\b|\b(?:oak|maple|pine|birch|walnut|cherry|beech|poplar|cedar|spruce|fir|ash|mahogany|teak)\b"),
)
_GRADES = (
    ("stainless", r"\b(?:aisi ?)?(?:30[1-4]|316|321|410|416|420|430|440|1[57]-[457])[a-z]*\b|\b1\.4\d{3}"),
    ("toolsteel", r"tool ?-?steel|high ?-?speed ?-?steel|\b(?:w1|o1|o2|a2|a6|d2|s7|h1[13]|l6)\b|\b1\.[23]\d{3}\b"),
    ("alloy", r"^(?=.*anneal).*(?:\b41[45]\d\b|\b41l40\b|\b43\d\d\b|42crmo|34crnimo|\b1\.(?:7225|6582)\b)"),
    ("prehard", r"\bp-?20\b|\b41[45]\d(?:ph|ht)?\b|\b41l40\b|\b43\d\d(?:ph|ht)?\b|42crmo|34crnimo|\b1\.(?:7225|6582)\b"),
    ("alloy", r"alloy steel|chromoly|chrome-? ?mol|spring steel|\b(?:41\d\d|86\d\d|51[2-6]0|6150|9310|52100|10[6-9]\d)[a-z]*\b|\b1\.[5-8]\d{3}\b"),
    ("steel", r"\b(?:rrs|a36|12l14|1215)\b|\b1[01]\d\d[a-z]*\b|\bst ?\d\d|\bs(?:235|275|355)|\b1\.[01]\d{3}\b"),
    ("aluminum", r"\b(?:alu?|a)?-?(?:[257]0\d\d|60\d\d|61[016]\d|6262|6351|2219|7175)(?:-?[tho]\d*)?\b"),
    ("brass", r"\bc?360\b"),
)


def material_of(text: Any) -> str | None:
    """The row of CUTTING for a material by its name or grade ("6061-T6", "1018 CRS", "304"); None: not known."""
    low = re.sub(r"\s+", " ", (str(text or "").strip() or "aluminum").lower())

    def of(rows: Any) -> tuple | None:
        return next((r for r in rows if re.search(r[1], low)), None)
    hit = of(_NAMES) or of(_GRADES)
    return (of(_GRADES[:5]) or ("steel",))[0] if hit and hit[0] == "=" else hit[0] if hit else None


def default_cutting_params(material: str = "aluminum", tool_diam: float = 0.25, units: str = "inch", *, use: str = "mill", flutes: int = 0, max_rpm: float = 0, edge: str = "hss", spindle: dict | None = None) -> dict[str, float]:
    """Spindle speed, feeds and depth per pass for a tool of high-speed steel, or of carbide (edge), by the rules of the PART page (planner/part_cam.js):
    the bite grows with the tool, and the feed belongs to the speed the spindle can really turn."""
    k = 25.4 if units == "mm" else 1.0
    d = max(0.03, float(tool_diam or 0.25) / k)
    m = CUTTING[material_of(material) or "titanium"]
    limit = float(max_rpm or MAX_RPM)
    hard = CARBIDE.get(material_of(material) or "") if edge == "carbide" and use in ("mill", "drill") else None
    rpm = min(limit, 12 * (hard or m)["mill" if use == "mill" else "drill"] / (math.pi * d)) * (0.6 if use == "chamfer" else 1.0)
    rpm = min(limit, round(rpm / 50) * 50 if rpm > 500 else max(20, round(rpm / 10) * 10))
    turn = max(0.0008, min(0.010, m["turn"] * d)) * (0.5 if use == "chamfer" else 1.0)
    s = spindle or SPINDLE
    bite = max(0.0004, min(0.004, m["tooth"] * d), min(hard["most"], hard["tooth"] * d) if hard else 0)

    def feed_at(r: float) -> float:
        horses = s["hp"] * SHARE * min(1.0, r / (s["low"] if s["low"] and r <= s["low"] else s["full"]))
        most = horses * POWER[material_of(material) or "titanium"] / (0.6 * d * m["deep"] * d) if use == "mill" else 60.0
        return max(0.5, min(60.0, r * (flutes or 2) * bite, most))
    if s["low"] and use == "mill" and rpm > s["low"] and feed_at(s["low"]) > feed_at(rpm):
        rpm = s["low"] // 10 * 10             # a big cutter in hard metal is done sooner in the low gear
    feed = feed_at(rpm)
    # an end mill going straight down takes less than a drill of its size
    plunge = max(0.3, min(60.0, rpm * turn * (1.0 if use != "mill" else 0.4)))

    def nice(v: float) -> float:
        v *= k
        return round(v * 2) / 2 if v >= 10 else round(v, 1)
    return {
        "rpm": rpm,
        "feed": nice(feed),
        "plunge": nice(plunge),
        "finish_feed": nice(feed * 0.7),
        "stepdown": round(max(0.01, m["deep"] * d) * k, 3 if k == 1 else 2),
        "finish_allow": 0.15 if k > 1 else 0.005,
        "overlap": round(min(d * 0.2, 0.05) * k, 3 if k == 1 else 2),
    }


def normalize_part_spec(spec: dict) -> dict:
    """A part description with its block, units and zero in one spelling. What is missing or not understood is refused."""
    if not isinstance(spec, dict):
        raise ValueError("Part specification must be a dictionary")
    wrong: list[str] = []
    raw_name = str(spec.get("name", spec.get("part_name", "CADPART"))).strip()
    full = re.sub(r"[^A-Za-z0-9_-]", "", raw_name.upper()) or "CADPART"
    said = str(spec.get("units") or "inch").strip().lower().rstrip(".")
    units = "mm" if said in ("mm", "metric", "millimeter", "millimeters", "millimetre", "millimetres") else "inch" if said in ("inch", "inches", "in", "imperial", '"') else ""
    if not units:
        wrong.append(f"units {said!r} is not \"inch\" or \"mm\"")
    zero = re.sub(r"[^a-z]+", " ", str(spec.get("origin") or "corner").lower()).strip()
    origin = "center" if re.fullmatch(r"(?:top )?(?:center|centre|middle)(?: top)?", zero) else "corner" if re.fullmatch(r"(?:top )?(?:(?:lower|bottom|front) left |left front |left lower )?(?:front )?corner(?: top)?", zero) else ""
    if not origin:
        wrong.append(f"origin {zero!r} is not \"corner\" (the left front one) or \"center\"")
    stock_raw = spec.get("stock") if isinstance(spec.get("stock"), dict) else {}
    size: dict[str, float] = {}
    d_stk = stock_raw.get("diameter", spec.get("stock_diameter"))
    for axis, words in (("x", ("x", "width")), ("y", ("y", "height", "depth")), ("z", ("z", "thickness"))):
        v = next((stock_raw[w] for w in words if stock_raw.get(w) is not None), spec.get(f"stock_{axis}", d_stk if axis != "z" else None))
        try:
            size[axis] = float(v)
            if not (math.isfinite(size[axis]) and size[axis] > 0):
                raise ValueError
        except (TypeError, ValueError):
            wrong.append(f"stock {axis} " + ("is missing" if v is None else f"{v!r} is not a size"))
    extra = [k for k in stock_raw if k not in ("x", "y", "z", "width", "height", "depth", "thickness", "diameter")]
    if extra:
        wrong.append(f"stock has {', '.join(map(repr, extra))}: it takes x, y and z")
    feats_in = spec.get("features") if isinstance(spec.get("features"), list) else []
    if not feats_in:
        wrong.append("there is no feature")
    if wrong:
        raise ValueError("nothing was made. " + "; ".join(wrong))
    return {
        "name": full[:8],
        "full_name": full,
        "units": units,
        "material": re.sub(r"[^\w .,/+()-]", "", str(spec.get("material") or "aluminum")).strip()[:60] or "aluminum",         # (it goes into the text of a script)
        "origin": origin,
        "stock": size,
        "default_tool": spec.get("tool", spec.get("default_tool")),
        "features": [dict(f) for f in feats_in if isinstance(f, dict)],
    }


def _stock_bounds(spec: dict) -> tuple[float, float, float, float, float, float]:
    sx = float(spec["stock"]["x"])
    sy = float(spec["stock"]["y"])
    sz = float(spec["stock"]["z"])
    if spec["origin"] == "center":
        return (-0.5 * sx, 0.5 * sx, -0.5 * sy, 0.5 * sy, -sz, 0.0)
    return (0.0, sx, 0.0, sy, -sz, 0.0)


def analytical_wireframe_edges(spec: dict) -> list[tuple[float, float, float, float, float, float]]:
    """The part's outlines (in inches) without build123d."""
    norm = normalize_part_spec(spec)
    return part_features.edges(norm, part_features.read(norm))


def generate_build123d_script(spec: dict) -> str:
    """The part as build123d code (`from build123d import *`)."""
    norm = normalize_part_spec(spec)
    return part_features.script(norm, part_features.read(norm))


def validate_build123d_ast(script: str) -> None:
    """Reject non-allowlisted imports and dangerous calls before running Build123D."""
    tree = ast.parse(script)
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                top = (alias.name or "").split(".", 1)[0]
                if top not in _ALLOWED_IMPORTS:
                    raise ValueError(f"Disallowed import '{top}' in Build123D script")
        elif isinstance(node, ast.ImportFrom):
            top = (node.module or "").split(".", 1)[0]
            if top not in _ALLOWED_IMPORTS:
                raise ValueError(f"Disallowed import-from '{top}' in Build123D script")
        elif isinstance(node, ast.Call):
            if isinstance(node.func, ast.Name) and node.func.id in _DISALLOWED_CALLS:
                raise ValueError(f"Disallowed call '{node.func.id}' in Build123D script")


def find_build123d_python() -> str | None:
    """Locate a Python interpreter that has `build123d` installed, if any."""
    candidates = [
        os.environ.get("CONVOMILL_CAD_PYTHON", "").strip(),
        str(Path("~/.local/share/convomill-voice/venv/bin/python").expanduser()),
        sys.executable,
        shutil.which("python3") or "",
    ]
    seen: set[str] = set()
    for py in candidates:
        if not py or py in seen or not Path(py).exists():
            continue
        seen.add(py)
        try:
            res = subprocess.run(
                [py, "-c", "import build123d"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=4.0,
                check=False,
            )
            if res.returncode == 0:
                return py
        except Exception:
            continue
    return None


def run_build123d_script(
    script: str,
    spec: dict,
    out_dir: Path | None = None,
    timeout_s: float = 15.0,
    feats: list[dict] | None = None,
) -> dict:
    """Validate and run Build123D script if installed, else return analytical wireframe."""
    validate_build123d_ast(script)
    name = spec.get("name", "CADPART")
    if out_dir is None:
        out_dir = Path(tempfile.gettempdir()) / "convomill_cad" / name
    out_dir.mkdir(parents=True, exist_ok=True)
    script_path = out_dir / f"{name}_cad.py"
    script_path.write_text(script, encoding="utf-8")

    fallback_edges = part_features.edges(spec, feats) if feats is not None else analytical_wireframe_edges(spec)
    bx0, bx1, by0, by1, bz0, bz1 = _stock_bounds(spec)
    fallback_bbox = {"x": [bx0, bx1], "y": [by0, by1], "z": [bz0, bz1]}

    cad_py = find_build123d_python()
    if not cad_py:
        return {
            "build123d_executed": False,
            "note": "Build123D not installed in env (using analytical CAD wireframe; run setup-voice-env.sh for STEP/STL export)",
            "script_path": str(script_path),
            "step_path": "",
            "stl_path": "",
            "stock_bbox": fallback_bbox,
            "edges": fallback_edges,
        }

    try:
        proc = subprocess.run(
            [cad_py, str(script_path), "--export-dir", str(out_dir), "--name", name],
            capture_output=True,
            env={k: v for k, v in os.environ.items() if not k.endswith("_API_KEY")},          # an assistant wrote that script
            text=True,
            timeout=timeout_s,
            check=False,
        )
        if proc.returncode != 0:
            err = (proc.stderr or proc.stdout or "Build123D subprocess failed").strip().splitlines()[-1]
            return {
                "build123d_executed": False,
                "note": f"Build123D error ({err}); fell back to analytical wireframe",
                "script_path": str(script_path),
                "step_path": "",
                "stl_path": "",
                "stock_bbox": fallback_bbox,
                "edges": fallback_edges,
            }
        data = json.loads(proc.stdout.strip().splitlines()[-1])
        return {
            "build123d_executed": True,
            "note": "Build123D STEP/STL exported",
            "script_path": str(script_path),
            "step_path": str(data.get("step_path", "")),
            "stl_path": str(data.get("stl_path", "")),
            "stock_bbox": fallback_bbox,                 # the block, not the finished part (a faced one is lower)
            "edges": data.get("edges") or fallback_edges,
        }
    except Exception as exc:
        return {
            "build123d_executed": False,
            "note": f"Build123D fallback ({exc})",
            "script_path": str(script_path),
            "step_path": "",
            "stl_path": "",
            "stock_bbox": fallback_bbox,
            "edges": fallback_edges,
        }


def compile_spec_to_dp(
    spec: dict,
    tools: list[dict] | list[Any] | None = None,
    *,
    custom_script: str | None = None,
    out_dir: Path | None = None,
    max_rpm: float = 0,
    spindle: dict | None = None,
) -> dict:
    """Compile a structured PartSpec into Build123D CAD + validated ConvoMill `.dp` code."""
    norm = normalize_part_spec(spec)
    units = norm["units"]
    mat = norm["material"]
    retract_z = 1.0 if units == "inch" else 25.0

    # one exact list of features gives both the program and the model
    feats = part_features.read(norm, _normalize_tool_list(tools))
    ops, warnings = part_features.plan(norm, feats, tools, max_rpm, spindle)
    dry = material_of(mat) in DRY
    if dry:
        warnings.append(f"{mat} is cut dry: the program leaves the coolant off. Suck its dust up, and wear a mask")

    # Group operations by tool while keeping first-seen tool order
    tool_order: list[int] = []
    for tnum, _d, _f in ops:
        if tnum not in tool_order:
            tool_order.append(tnum)

    blocks: list[ProgBlock] = [
        ProgBlock("T", {"T": f"{norm['name']} CAD-CAM ({mat.upper()})"}),
    ]
    if units == "mm":
        blocks.append(ProgBlock("S", {"P": "1"}))
    else:
        blocks.append(ProgBlock("9", {"M": "00"}))

    first_tool = True
    for tnum in tool_order:
        tool_ops = [(td, f) for tn, td, f in ops if tn == tnum]
        diam = tool_ops[0][0]
        cp = part_features.speeds(norm, tools, tnum, diam, max_rpm, spindle)
        hdr = {"E": "1", "T": tool_word(tnum), "S": str(int(cp["rpm"])), "M": "3"} if first_tool else {"T": tool_word(tnum), "S": str(int(cp["rpm"])), "M": "3"}
        words = part_features.carbide_words(tools, tnum)       # these speeds are for that, whatever is in the holder
        if words:
            blocks.append(ProgBlock("T", {"T": words}))
        blocks.append(ProgBlock("9", hdr))
        if not dry:
            blocks.append(ProgBlock("9", {"M": "8"}))
        first_tool = False

        for _td, op_blocks in tool_ops:
            blocks.extend(op_blocks)

    blocks.append(ProgBlock("0", {"Z": _fmt_num(retract_z), "G": "0"}))
    blocks.append(ProgBlock("9", {"M": "5"}, extra_words=[("M", "9")]))
    blocks.append(ProgBlock("9", {"M": "30"}))

    dp_lines = [b.format(i + 1) for i, b in enumerate(blocks)]
    dp_text = build_dp_program(norm["name"], dp_lines, include_end=True)
    res = validate_dp_program(dp_text, units=units, name=f"{norm['name']}.DP")

    script = (custom_script or "").strip() or part_features.script(norm, feats)
    cad_res = run_build123d_script(script, norm, out_dir=out_dir, feats=feats)

    return {
        "ok": bool(res.ok),
        "prog_name": norm["name"],
        "full_name": norm["full_name"],
        "units": units,
        "material": mat,
        "origin": norm["origin"],
        "stock": norm["stock"],
        "part_spec": norm,
        "tools_used": tool_order,
        "block_count": len(blocks),
        "dp_text": dp_text,
        "gcode": res.gcode if res.ok else "",
        "errors": [str(e) for e in getattr(res, "errors", [])],
        "warnings": warnings + [str(w) for w in getattr(res, "warnings", [])],
        "script": script,
        "script_path": cad_res["script_path"],
        "step_path": cad_res["step_path"],
        "stl_path": cad_res["stl_path"],
        "stock_bbox": cad_res["stock_bbox"],
        "edges": cad_res["edges"],
        "build123d_executed": cad_res["build123d_executed"],
        "build123d_note": cad_res["note"],
    }
