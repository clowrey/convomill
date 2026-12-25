"""What lies on the shop's shelf: bars, plates and offcuts, with size, material, how many, and what one cost; and which of them a program's block is sawn from.
Beside it whether somebody has gone through the first set-up (page/shop/next_first.js), and what was only confirmed there.

Kept with the shop's other facts (shop_facts.py, shop.json), by the tool table it goes with; which piece suits a part is page/shop/shop_shelf.js.

  shelf   {"next": 4, "pieces": [{id: "S3", kind: "bar" | "plate", off: an offcut, size: [long, wide, thick] in inches, material, many, price: of one}],
           "uses": {program: {id, block: [x, y, z], saw: [[long, wide, thick] to saw off], left: [{kind, size}], run: the last run that was asked about}}}
           A bar is sawn to length only, a plate both ways. Nothing leaves the shelf by itself: take() is somebody's answer, once for each run.
  first   {"done": true, "have": ["tools", ...]}
"""
from __future__ import annotations

import re
import time

from shop_facts import ShopFacts, _name, _number, _whole

PIECES, USES, MANY = 500, 1000, 100000
MOST = 1000.0                                       # inches: no piece is longer
STEPS = ("tools", "work", "touch")                  # what the first set-up can only confirm: nothing else in the settings says it


def _size(v) -> list[float] | None:
    return [round(float(x), 5) for x in v] if isinstance(v, (list, tuple)) and len(v) == 3 and all(_number(x, MOST, 0.005) for x in v) else None


def read_piece(q) -> tuple[dict | None, str]:
    """A piece as it is kept, without its id; or what is wrong with it"""
    if not isinstance(q, dict) or q.get("kind") not in ("bar", "plate"):
        return None, "Is it a bar or a plate?"
    size = _size(q.get("size"))
    if not size:
        return None, "Its size: three numbers, such as 12, 4 and 1/2"
    if q["kind"] == "plate" and size[2] > min(size[:2]) + 1e-6:
        return None, "A plate: length and width first, then how thick it is"
    if not isinstance(q.get("material"), str) or not re.fullmatch(r"[a-z]{2,20}", q["material"]):
        return None, "Of which material is it?"
    many = q.get("many", 1)
    if not _whole(many) or not 1 <= many <= MANY:
        return None, "How many: a whole number from 1 on"
    price = q.get("price")
    if price is not None and not _number(price, 1e6):
        return None, "What one cost: a number, or nothing"
    return {"kind": q["kind"], **({"off": True} if q.get("off") is True else {}), "size": size, "material": q["material"], "many": many, **({"price": float(price)} if price else {})}, ""


def _use(q) -> dict | None:
    if not isinstance(q, dict) or not re.fullmatch(r"S\d{1,9}", str(q.get("id"))) or not (block := _size(q.get("block"))):
        return None
    lists = [q.get(k) if isinstance(q.get(k), list) else [] for k in ("saw", "left")]
    saw = [s for s in map(_size, lists[0][:4]) if s]
    left = [{"kind": x["kind"], "size": s} for x in lists[1][:4] if isinstance(x, dict) and x.get("kind") in ("bar", "plate") and (s := _size(x.get("size")))]
    run = q.get("run")
    return {"id": q["id"], "block": block, "saw": saw, "left": left, "run": run if _number(run, 1e15) else 0}


class ShopShelf:
    """facts: the file it is in, and the lock that goes with it"""

    def __init__(self, facts: ShopFacts):
        self._facts = facts

    def _read(self) -> dict:
        raw = self._facts.mine().get("shelf")
        raw = raw if isinstance(raw, dict) else {}
        pieces = []
        for q in raw.get("pieces") if isinstance(raw.get("pieces"), list) else []:
            one = read_piece(q)[0]
            if one and re.fullmatch(r"S\d{1,9}", str(q.get("id"))):
                pieces.append({"id": q["id"], **one})
        uses = {k: u for k, v in (raw["uses"].items() if isinstance(raw.get("uses"), dict) else ()) if _name(k) and (u := _use(v))}
        return {"next": max([raw["next"] if _whole(raw.get("next")) else 1, *(int(p["id"][1:]) + 1 for p in pieces)]), "pieces": pieces, "uses": uses}

    def says(self) -> dict:
        """For the page: {} while there is nothing to say"""
        shelf, first = self._read(), self._facts.mine().get("first")
        return {**({"shelf": shelf} if shelf["pieces"] or shelf["uses"] else {}), **({"first": first} if isinstance(first, dict) and first else {})}

    @staticmethod
    def _add(shelf: dict, piece: dict) -> None:
        """One like it that is there already has one more; the newer price counts"""
        same = lambda q: all(q.get(k) == piece.get(k) for k in ("kind", "off", "material")) and all(abs(a - b) < 1e-3 for a, b in zip(q["size"], piece["size"]))  # noqa: E731
        was = next((q for q in shelf["pieces"] if same(q)), None)
        if was:
            was["many"] = min(MANY, was["many"] + piece["many"])
            if "price" in piece:
                was["price"] = piece["price"]
            return
        shelf["pieces"].append({"id": f"S{shelf['next']}", **piece})
        shelf["next"] += 1

    def action(self, req: dict, now: float | None = None) -> tuple[bool, str]:
        """{"piece": {...}} (with an id: that one is like this now) | {"drop": id} | {"use": {...} or None, "program"} | {"take": true | false, "keep": [which of what is left goes back], "program", "run"} |
        {"all": {...}}: as a browser has kept it"""
        ms = int((time.time() if now is None else now) * 1000)
        with self._facts.lock:
            shelf, msg = self._read(), ""
            if "all" in req:
                if shelf["pieces"] or shelf["uses"]:
                    return False, "There is a shelf already"
                self._facts.keep(shelf=req["all"] if isinstance(req["all"], dict) else {})
                shelf = self._read()                            # (only what can be read of it)
            elif "piece" in req:
                piece, wrong = read_piece(req["piece"])
                if not piece:
                    return False, wrong
                own = req["piece"].get("id")
                if own:
                    at = next((i for i, q in enumerate(shelf["pieces"]) if q["id"] == own), None)
                    if at is None:
                        return False, "That piece is not on the shelf any more"
                    shelf["pieces"][at] = {"id": own, **piece}
                elif len(shelf["pieces"]) >= PIECES:
                    return False, f"The shelf holds {PIECES} kinds of pieces"
                else:
                    self._add(shelf, piece)
            elif "drop" in req:
                shelf["pieces"] = [q for q in shelf["pieces"] if q["id"] != req["drop"]]
            elif "use" in req or "take" in req:
                name = req.get("program")
                if not _name(name):
                    return False, "Which program is it for?"
                if "use" in req:
                    shelf["uses"].pop(name, None)
                    if req["use"] is not None:
                        use = _use(req["use"])
                        if not use or not any(q["id"] == use["id"] for q in shelf["pieces"]):
                            return False, "That piece is not on the shelf any more"
                        shelf["uses"][name] = {**use, "run": ms}          # (runs before that were cut from something else)
                        shelf["uses"] = dict(list(shelf["uses"].items())[-USES:])
                else:
                    ok, msg = self._take(shelf, name, req, ms)
                    if not ok:
                        return False, msg
            else:
                return False, "What is to be done with the shelf?"
            try:
                self._facts.keep(shelf=shelf)
            except OSError as e:
                return False, f"Not kept: {e}"
        return True, msg

    def _take(self, shelf: dict, name: str, req: dict, ms: int) -> tuple[bool, str]:
        use, run = shelf["uses"].get(name), req.get("run")
        if not use:
            return False, "This program takes no piece from the shelf"
        run = run if _number(run, 1e15) and run > 0 else ms
        if run <= use["run"]:                                   # two pages were open, and both asked
            return False, "That was answered already"
        use["run"] = run
        if req.get("take") is not True:
            return True, ""
        piece = next((q for q in shelf["pieces"] if q["id"] == use["id"]), None)
        if not piece:
            return False, "That piece is not on the shelf any more"
        piece["many"] -= 1
        if not piece["many"]:
            shelf["pieces"].remove(piece)
            del shelf["uses"][name]
        keep = req.get("keep") if isinstance(req.get("keep"), list) else []
        for i, q in enumerate(use["left"]):
            if i in keep:
                self._add(shelf, {"kind": q["kind"], "off": True, "size": q["size"], "material": piece["material"], "many": 1})
        return True, "Taken off the shelf" + ("" if piece["many"] else ". That was the last one like it")

    def set_first(self, said) -> tuple[bool, str]:
        """{done, have: what was confirmed}: what is named changes"""
        if not isinstance(said, dict):
            return False, "The set-up did not arrive"
        with self._facts.lock:
            was = self._facts.mine().get("first")
            was = was if isinstance(was, dict) else {}
            have = [k for k in STEPS if k in (said["have"] if isinstance(said.get("have"), list) else was.get("have") or [])]
            try:
                self._facts.keep(first={"done": bool(said.get("done", was.get("done"))), "have": have})
            except OSError as e:
                return False, f"Not kept: {e}"
        return True, ""
