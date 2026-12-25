"""What somebody changed on the drawing of a part (page/drawing/next_drawing.js), kept with the program: "part_drawing" in its .cad.json, so that it
goes along in a .millpart. The drawing itself is not kept: it is worked out from the part each time. Here is only what can't be: the words in
its title block, sizes that were moved, left out or added, notes, and how it is to be shown. The page reads it with care of its own.
"""
from __future__ import annotations

import json
import math

KEYS = {"title": dict, "out": list, "moved": dict, "added": list, "notes": list, "units": str, "from": str, "angle": str, "page": str, "scale": (int, float), "hidden": bool, "section": bool}
MOST = 60_000


def _plain(v) -> bool:
    """nothing in it but words, numbers and lists of them"""
    if isinstance(v, dict):
        return all(isinstance(k, str) and _plain(q) for k, q in v.items())
    if isinstance(v, list):
        return all(_plain(q) for q in v)
    return v is None or isinstance(v, (str, bool, int)) or (isinstance(v, float) and math.isfinite(v))


def read(said) -> tuple[dict | None, str]:
    """(what is kept, "") or (None, why not)"""
    if not isinstance(said, dict) or not _plain(said):
        return None, "The changes to the drawing can't be read"
    out = {k: said[k] for k, kind in KEYS.items() if k in said and isinstance(said[k], kind)}
    if len(json.dumps(out)) > MOST:
        return None, "There are too many changes on the drawing to keep them"
    return out, ""


def kept(raw: dict) -> dict:
    """of a sidecar that was read; {}: nobody changed anything"""
    return read(raw.get("part_drawing"))[0] or {}
