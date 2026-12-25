"""The usual numbers and words for whatever nobody has said yet, for the service: read out of planner/usual.js, where each stands with its reason."""
from __future__ import annotations

import json
from functools import lru_cache

import folders


@lru_cache(maxsize=1)
def _table() -> dict:
    text = folders.page_file("usual.js").read_text(encoding="utf-8")
    return json.loads(text[text.index("TABLE = ") + 8:text.index("\n};") + 2])


def usual(of: str, what: str):
    return _table()[of][what][0]
