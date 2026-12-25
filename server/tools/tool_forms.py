"""Cutters that give a shape in one pass, read from their words: the same as planner/tools/tool_forms.js, for the service's pictures of them."""
from __future__ import annotations

import re

_NUM = r"(\d+[\s-]+\d+/\d+|\d+/\d+|\d*\.\d+|\d+)"
_UNIT = r"\s*(mm\b|millimet(?:er|re)s?\b|in\b|inch(?:es)?\b|[\"\u2033])?"
_ROUND = re.compile(r"corner\s*-?\s*round|(?:\brounding|\bround)\s*-?\s*over|\bedge\s*-?\s*rounding|\bconcave\b|quarter\s*-?\s*(?:round|circle)")
_END = r"(?:pilot|small\s+(?:end|dia(?:meter)?)|end\s+dia(?:meter)?|tip)"
_FREE = r"(?<![\w./-])"


def _all(*patterns: str) -> list[re.Pattern]:
    return [re.compile(p, re.IGNORECASE | re.ASCII) for p in patterns]


_RADIUS = _all(_FREE + _NUM + _UNIT + r"[\s-]*(?:R\b|rad(?:ius)?\b)", r"\bR\s*[=:]?\s*" + _NUM + _UNIT, r"\brad(?:ius)?\s*(?:of|[=:])?\s*" + _NUM + _UNIT,
               _FREE + _NUM + _UNIT + r"\s*(?:corner\s*-?\s*round|(?:rounding|round)\s*-?\s*over|concave)")
_SMALL = _all(_FREE + _NUM + _UNIT + r"\s*(?:dia(?:meter)?\s+)?" + _END + r"\b", r"\b" + _END + r"(?:\s+dia(?:meter)?)?\s*(?:of|[=:])?\s*[\u2300\u00d8]?\s*" + _NUM + _UNIT)
_HIGH = _all(_FREE + _NUM + _UNIT + r"\s*(?:up\s+)?to\s+(?:the\s+|its\s+)?shoulder\b", r"\bshoulder\s*(?:at|[=:])?\s*" + _NUM + _UNIT)


def _value(text: str) -> float:
    total = 0.0
    for part in re.split(r"[\s-]+", text.strip()):
        a, _, b = part.partition("/")
        if b and not float(b):
            return 0.0
        total += float(a) / float(b) if b else float(a)
    return total


def _find(patterns: list[re.Pattern], text: str, most: float) -> tuple[float, str]:
    for p in patterns:
        m = p.search(text)
        if not m:
            continue
        v = _value(m.group(1))
        mm = m.group(2).lower().startswith("m") if m.group(2) else "/" not in m.group(1) and v > most
        if v > 0:
            return (v / 25.4 if mm else v), f"{text[:m.start()]} , {text[m.end():]}"
    return 0.0, text


WIDEST = 2.6            # inches: no such cutter is wider, so the table is in millimetres


def round_shape(comment: str, diameter: float) -> dict | None:
    """A corner rounding cutter's shape in the table's unit: {"corner_radius", "tip_dia": its small end, "head_height": how far up the round begins}, or None"""
    if diameter > WIDEST:
        got = round_shape(comment, diameter / 25.4)
        return got and {k: v * 25.4 for k, v in got.items()}
    text = str(comment or "")
    if not _ROUND.search(text.lower()) or re.search(r"\bback\s*-?\s*(?:side|corner|round|cut)|\bbottom\s+(?:edge|corner)", text, re.IGNORECASE):
        return None
    words = re.sub(r"^[;\s]*\[[^\]]*\]", "", text)
    r, words = _find(_RADIUS, words, diameter / 2)
    high, words = _find(_HIGH, words, 2 * diameter)
    small, _ = _find(_SMALL, words, diameter)
    if not r or 2 * r > diameter + 0.002 or (small and small + 2 * r > diameter + 0.006) or (high and high < r - 0.003):
        return None
    return {"corner_radius": r, "tip_dia": small or max(0.0, diameter - 2 * r), "head_height": max(0.0, high - r) if high else 0.0}


def form_use(low: str) -> str:
    """What such a cutter is, "" for any other: formUse() in planner/tools/tool_forms.js. low: its words in small letters"""
    if re.search(r"\bstep(?:ped)?\s*-?\s*(?:drill|bit)s?\b|\bcone\s*-?\s*(?:drill|bit)\b|\bsubland\b", low):
        return "step"
    if re.search(r"\bannular\b|\bhole\s*-?\s*saw|\btrepan|\bcore\s*-?\s*drill", low):
        return "annular"
    if re.search(r"\bspot\s*-?\s*fac", low):
        return "spotface"
    if _ROUND.search(low):
        return "round"
    if re.search(r"\bthread|\btap\b", low):
        return ""
    if re.search(r"\bwoodruff\b|\bslit(?:ting)?\s*-?\s*saw|\bjewell?er'?s?\s+saw|\bscrew\s*-?\s*slot(?:ting)?\s+(?:saw|cutter)|\bside\s*(?:milling|and\s+face|&\s*face)\b", low):
        return "undercut"
    if re.search(r"\bcorn\s*-?\s*cob|\brougher\b|\broughing\b.*\b(?:end\s*-?\s*mills?|cutter|em)\b|\b(?:end\s*-?\s*mills?|em)\b.*\b(?:roughing|serrated|wavy)\b|\b(?:serrated|wavy|hogging)\b.*\bend\s*-?\s*mills?\b", low) and not re.search(r"\bfinish|\bball\b|\bface\b|\bbull\b", low):
        return "rougher"
    return ""
