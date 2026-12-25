"""Somebody's own building blocks for the parts that are built by hand: patterns of shapes kept under a name (page/build-by-hand/own_blocks.js makes them and looks them through again).

  GET  /api/blocks    {ok, blocks: the newest first, gone: which of the two that come with the page were thrown away}
  POST /api/blocks    {"action": "keep", "block": {...}}: a new one, or with an "id" that one is like this now; "at": where in the list a new one goes
                      {"action": "drop", "id"} | {"action": "back", "block", "at"}: one that was thrown away is there again

Here they are only data: texts, numbers and lists of them, not too many. What they mean is the page's business, and it takes nothing from them that a form can't have.
The file: blocks.json beside the shop's other settings. One that can't be read is left alone, and nothing is written over it.
"""
from __future__ import annotations

import json
import math
import re
import threading
from pathlib import Path
from typing import Callable

BLOCKS, LETTERS, ALL = 300, 400_000, 20_000_000            # how many; how long one may be (one with a font of its own is long); all of them together
OWN, START = re.compile(r"B\d{1,9}"), re.compile(r"start-\d")
KEYS = frozenset({"name", "units", "t", "shapes", "tight", "fonts", "plate", "edge"})


def _plain(v, deep: int = 0) -> bool:
    """texts, numbers, and lists and names of them"""
    if isinstance(v, dict):
        return deep < 9 and all(isinstance(k, str) and _plain(x, deep + 1) for k, x in v.items())
    if isinstance(v, list):
        return deep < 9 and all(_plain(x, deep + 1) for x in v)
    return v is None or isinstance(v, (str, bool, int)) or (isinstance(v, float) and math.isfinite(v))


def read_block(q) -> tuple[dict | None, str]:
    """A block as it is kept, without its id; or what is wrong with it"""
    if not isinstance(q, dict) or not isinstance(q.get("name"), str) or not q["name"].strip():
        return None, "Give it a name"
    if q.get("units") not in ("mm", "inch") or not isinstance(q.get("shapes"), list) or len(q["shapes"]) > 60 or not all(isinstance(s, dict) for s in q["shapes"]):
        return None, "There are no shapes in it"
    if not q["shapes"] and not (isinstance(q.get("plate"), dict) and isinstance(q.get("edge"), list) and q["edge"]):          # (a whole part can have all of it at its edges and on its sides)
        return None, "There are no shapes in it"
    out = {k: v for k, v in q.items() if k in KEYS}
    if not _plain(out) or len(json.dumps(out)) > LETTERS:
        return None, "It is too big to be kept"
    return {**out, "name": " ".join(q["name"].split())[:40]}, ""


class OwnBlocks:
    def __init__(self, path: Callable[[], Path]):
        self.path = path
        self._lock = threading.RLock()

    def _read(self) -> dict | None:
        """None: there is a file, and nobody can read it"""
        path = self.path()
        try:
            raw = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}
        except (OSError, ValueError):
            return None
        if not isinstance(raw, dict):
            return None
        blocks = []
        for q in raw.get("blocks") if isinstance(raw.get("blocks"), list) else []:
            own, one = q.get("id") if isinstance(q, dict) else None, read_block(q)[0]
            if one and isinstance(own, str) and (OWN.fullmatch(own) or START.fullmatch(own)) and not any(b["id"] == own for b in blocks):
                blocks.append({"id": own, **one})
        gone = [g for g in raw.get("gone") if isinstance(g, str) and START.fullmatch(g)] if isinstance(raw.get("gone"), list) else []
        said = raw.get("next")
        return {"next": max([said if isinstance(said, int) and not isinstance(said, bool) and 0 < said < 10 ** 9 else 1, *(int(b["id"][1:]) + 1 for b in blocks if OWN.fullmatch(b["id"]))]), "blocks": blocks, "gone": gone}

    def _write(self, kept: dict) -> str:
        text, path = json.dumps(kept), self.path()
        if len(text) > ALL:
            return "There is no more room for it: throw some of your blocks away"
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            new = path.with_name(f"{path.name}.new")
            new.write_text(text, encoding="utf-8")
            new.replace(path)
        except OSError as e:
            return f"Not kept: {e}"
        return ""

    def says(self) -> dict:
        with self._lock:
            kept = self._read()
        return {"ok": True, "blocks": kept["blocks"], "gone": kept["gone"]} if kept else {"ok": False, "message": "The file with your own blocks can't be read"}

    def action(self, req: dict) -> dict:
        with self._lock:
            kept, wrong, own = self._read(), "", None
            if kept is None:
                return self.says()
            act, blocks = req.get("action"), kept["blocks"]
            if act in ("keep", "back"):
                one, wrong = read_block(req.get("block"))
                own = req["block"].get("id") if one else None
                own = own if isinstance(own, str) and (OWN.fullmatch(own) or START.fullmatch(own)) else None
                at = next((i for i, b in enumerate(blocks) if own and b["id"] == own), None)
                if one and act == "keep" and own and OWN.fullmatch(own) and at is None:
                    own = None                                      # (thrown away on another page meanwhile: a new one, so that nothing is lost)
                if one and at is not None:
                    blocks[at] = {"id": own, **one}
                elif one and len(blocks) >= BLOCKS:
                    wrong = f"{BLOCKS} blocks can be kept: throw some away first"
                elif one:
                    if not own:
                        own = f"B{kept['next']}"
                        kept["next"] += 1
                    said = req.get("at")
                    blocks.insert(min(len(blocks), said) if isinstance(said, int) and not isinstance(said, bool) and said >= 0 else 0, {"id": own, **one})
                kept["gone"] = [g for g in kept["gone"] if g != own]
            elif act == "drop":
                own = req.get("id")
                kept["blocks"] = [b for b in blocks if b["id"] != own]
                if isinstance(own, str) and START.fullmatch(own) and own not in kept["gone"]:
                    kept["gone"].append(own)
            elif act == "start":                                    # (one that comes with the page and was thrown away as it came)
                own = req.get("id")
                kept["gone"] = [g for g in kept["gone"] if g != own]
            else:
                wrong = f"unknown action '{act}'"
            wrong = wrong or self._write(kept)
            return {**self.says(), **({"ok": False, "message": wrong} if wrong else {"id": own})}
