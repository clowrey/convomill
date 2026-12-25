"""What a tool is, read from its comment in the tool table: one reader for the console, its simulation and the part maker."""
from __future__ import annotations

import math
import re

from tool_forms import form_use, round_shape

_PROFILE_TAG_RE = re.compile(
    r"^\s*\[\s*(FLAT|BALL|BULL|CHAMFER|DRILL|T-?SLOT)(?:\s+([^\]]*))?\s*\]",
    re.IGNORECASE,
)
_NUM_LIT = r"[+-]?(?:\d+\.?\d*|\.\d+)"
_DEG_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(?:-?\s*deg\b|°)", re.IGNORECASE)


def _finite_nonneg(val) -> float:
    try:
        v = float(val or 0.0)
    except (TypeError, ValueError):
        return 0.0
    return max(0.0, v) if math.isfinite(v) else 0.0


def _dovetail_angle(raw: str) -> float:
    """a dovetail cutter's angle over its end, from its words; 0: they say none, or it is no such cutter"""
    m = _DEG_RE.search(raw) if "dovetail" in raw.lower() else None
    angle = _finite_nonneg(m.group(1)) if m else 0.0
    return angle if 30.0 <= angle <= 80.0 else 0.0


def parse_tool_profile(comment: str, diameter: float = 0.0) -> dict:
    """Parse tool shape and geometry from a tool.tbl ; comment and diameter."""
    dia = _finite_nonneg(diameter)
    raw = str(comment or "").strip().lstrip(";").strip()
    shape = "flat"
    tip_angle = 0.0
    tip_dia = 0.0
    corner_radius = 0.0
    head_height = 0.0
    neck_dia = 0.0
    explicit = False

    m_tag = _PROFILE_TAG_RE.match(raw)
    flute_tag = re.search(r"\[FLUTES\s+(\d{1,2})\]", raw, re.I)
    flute_tag = flute_tag or re.search(r"(?<![\d./])\b(\d{1,2})\s*-?\s*(?:flutes?|inserts?)\b", raw, re.I)
    if m_tag:
        explicit = True
        tag = m_tag.group(1).upper().replace("-", "")
        args = (m_tag.group(2) or "").strip()
        if tag == "FLAT":
            shape = "flat"
        elif tag == "BALL":
            shape = "ball"
        elif tag == "BULL":
            shape = "bull"
            m_r = re.search(rf"(?:R\s*|^\s*)({_NUM_LIT})", args, re.IGNORECASE)
            if m_r:
                corner_radius = _finite_nonneg(m_r.group(1))
        elif tag == "CHAMFER":
            shape = "chamfer"
            tip_angle = 90.0
            m_t = re.search(rf"\bT\s*({_NUM_LIT})", args, re.IGNORECASE)
            if m_t:
                tip_dia = _finite_nonneg(m_t.group(1))
                args_wo_t = args[:m_t.start()] + " " + args[m_t.end():]
            else:
                args_wo_t = args
            m_a = re.search(rf"(?:^|\s)(?:A\s*)?({_NUM_LIT})(?:\s*(?:deg|°))?(?=\s|$)", args_wo_t, re.IGNORECASE)
            if m_a:
                ang = _finite_nonneg(m_a.group(1))
                if 10.0 <= ang <= 175.0:
                    tip_angle = ang
        elif tag == "DRILL":
            shape = "drill"
            tip_angle = 118.0
            m_a = re.search(rf"(?:^|\s)(?:A\s*)?({_NUM_LIT})(?:\s*(?:deg|°))?(?=\s|$)", args, re.IGNORECASE)
            if m_a:
                ang = _finite_nonneg(m_a.group(1))
                if 10.0 <= ang <= 175.0:
                    tip_angle = ang
        elif tag == "TSLOT":
            shape = "tslot"
            m_h = re.search(rf"\bH\s*({_NUM_LIT})", args, re.IGNORECASE)
            if m_h:
                head_height = _finite_nonneg(m_h.group(1))
            m_n = re.search(rf"\bN\s*({_NUM_LIT})", args, re.IGNORECASE)
            if m_n:
                neck_dia = _finite_nonneg(m_n.group(1))
            tip_angle = _dovetail_angle(raw)
    else:
        low = raw.lower()
        form = round_shape(raw, dia)
        if form:
            shape = "round"
            corner_radius, tip_dia, head_height = form["corner_radius"], form["tip_dia"], form["head_height"]
        elif "ball" in low:
            shape = "ball"
        elif "bull" in low or "corner rad" in low:
            shape = "bull"
            m_r = re.search(r"(?<![a-z0-9])R\s*(\d*\.\d+|\d+\.\d*)", raw, re.IGNORECASE)
            if not m_r:
                m_r = re.search(r"corner\s*rad(?:ius)?\s*[:=]?\s*(\d+(?:\.\d*)?|\.\d+)", raw, re.IGNORECASE)
            if m_r:
                corner_radius = _finite_nonneg(m_r.group(1))
        elif re.search(r"\bengrav(?:er|ing)", low) and (_DEG_RE.search(raw) or not re.search(r"end\s*-?\s*mill", low)):
            # a pointed one, 60 degrees when nothing is said; "0.005 tip" is the flat at its point
            shape = "chamfer"
            m_deg = _DEG_RE.search(raw)
            ang = _finite_nonneg(m_deg.group(1)) if m_deg else 60.0
            tip_angle = ang if 10.0 <= ang <= 175.0 else 60.0
            m_t = re.search(r'(\d*\.\d+)\s*(?:in\b|")?\s*(?:flat\s*)?tip\b', raw, re.IGNORECASE) or re.search(r"\btip\s*(\d*\.\d+)", raw, re.IGNORECASE)
            if m_t:
                tip_dia = _finite_nonneg(m_t.group(1))
        elif any(k in low for k in ("chamfer", "countersink", "spot", "v-bit")):
            shape = "chamfer"
            tip_angle = 90.0
            m_deg = _DEG_RE.search(raw)
            if m_deg:
                ang = _finite_nonneg(m_deg.group(1))
                if 10.0 <= ang <= 175.0:
                    tip_angle = ang
        elif re.search(r"t-?slot|key\s?-?seat|dovetail|slitting|thread mill|woodruff", low):
            shape = "tslot"
            tip_angle = _dovetail_angle(raw)
        elif "drill" in low:
            shape = "drill"
            tip_angle = 118.0
            m_deg = _DEG_RE.search(raw)
            if m_deg:
                ang = _finite_nonneg(m_deg.group(1))
                if 10.0 <= ang <= 175.0:
                    tip_angle = ang

    return {
        "shape": shape,
        "diameter": dia,
        "flutes": int(flute_tag[1]) if flute_tag and 1 <= int(flute_tag[1]) <= 12 else 0,
        "tip_angle": tip_angle,
        "tip_dia": tip_dia,
        "corner_radius": corner_radius,
        "head_height": head_height,
        "neck_dia": neck_dia,
        "explicit": explicit,
    }


def cutting_edge(comment: str, use: str, unsaid: str = "") -> str:
    """What a tool's edges are made of, "carbide" or "hss": edgeOf() in planner/part_cam.js. unsaid: what the shop says of
    its end mills whose words don't tell."""
    low = str(comment or "").lower()
    if re.search(r"\bhss\b|high\s*-?\s*speed\s*steel|\bcobalt\b|\bhss-?co\b", low):
        return "hss"
    if re.search(r"carbide|\binserts?\b|\bindexable\b|\bvhm\b", low):
        return "carbide"
    return "carbide" if unsaid == "carbide" and use == "mill" else "hss"


_INSERTS_RE = re.compile(r"\bindexable\b|\binsert(?:s|ed)?\b|\btipped\b|\bbrazed\b|\bbutton\s*-?\s*(?:cutter|mill)|shoulder\s*-?\s*mill|\b(?:ap[ehkm][tw]|ap[ck]r|ad[ehkmp][tw]|ao[km]t|ax[km]t|bdmt|xo[em]x|tp[ekm][nrt]|tpgn|ln[emgkh][uxt]|so[ekm]t|an[ghem][xtu]|lo[eg][xu]|xn[gem][xu]|wn[gem][xu]|cc[gm]t|sd[ehkm][tw]|spg?mt|spgt|r390|se[ehkm][ntrw]|sp[ek][nr]|sn[eh]x|od[ehm][tw]|of[ekm][rt]|r[cdnp][eghkm][gntwx])(?![a-z])")
_NO_CENTER_RE = re.compile(r"\b(?:no|non|not|never|without|cannot|(?:can|won|don|doesn)['’]?t)\b[\s-]*(?:(?:for|to|be|a|any|at|in|on|the|its|made|meant|good|suited|does|cut|cutting)[\s-]+)*(?:cent(?:er|re)|plung)|\bncc\b")
_CENTER_RE = re.compile(r"\bcent(?:er|re)[\s-]*cut|\bcan plunge\b|\bplung(?:es|ing)\b")


def cuts_center(comment: str) -> bool:
    """False for a mill that can't go straight down: one with inserts whose words don't say it can, and one whose words say it can't
    (planner/tools/part_inserts.js has the whole of it)."""
    low = str(comment or "").lower()
    return not _NO_CENTER_RE.search(low) and (bool(_CENTER_RE.search(low)) or not _INSERTS_RE.search(low))


def tool_use(comment: str, shape: str) -> str:
    """What a tool is for: mill, drill, spot, chamfer, engrave, tap, threadmill, other, or "" (a flat tool without a name).
    The same rules as toolUse() in planner/part_cam.js, and "other" for what must not be used as an end mill."""
    text = str(comment or "")
    low = text.lower()
    if form_use(low):
        return "other"
    if re.search(r"thread\s*-?\s*mill", low):
        return "threadmill"
    if re.search(r"\btap\b", low) and not re.search(r"\btap\s*-?\s*drill", low):
        return "tap"
    if re.search(r"\bengrav(?:er|ing)", low):
        return "engrave"
    if re.search(r"\bspot|cent(?:er|re)\s*drill", low):
        return "spot"
    if shape in ("drill", "chamfer"):
        return shape
    if shape != "flat" or not cuts_center(low) or re.search(r"ream|boring|\bbore\b|counter\s*-?\s*bore|corner\s*-?\s*round|key\s*-?\s*(?:seat|way)|slitting|\bsaw\b|edge\s*finder|probe|indicator|fly\s*-?\s*cutter|face\s*-?\s*mill|shell\s*-?\s*(?:end\s*-?\s*)?mill|knurl|dovetail|\bv\s*-?\s*(?:bit|cutter)", low):
        return "other"
    if re.match(r"\s*;*\s*\[\s*flat", low) or re.search(r"end\s*-?\s*mill|slot drill|\bem\b", low):
        return "mill"
    return ""
