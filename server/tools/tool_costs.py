"""What the shop's tools cost, kept beside its other prices (shop_facts.py): what a new one costs, how many are in the drawer, how long one
lasts in each material, and every cutter that was taken out, with the reason. The sums are made on the page (planner/other-ways/tool_money.js); here is only
what somebody has said, and what the run log knew at that moment. It is in shop.json and nowhere else: not in a program, a .millpart or a log.

In that file, under the tool table it goes with:
  costs: {
    tools   {"7": {new: what a new one costs (of a cutter with inserts: its body), insert: what one insert costs, inserts: how many are in it,
             corners: how many edges each has, grind: what a regrind costs, grinds: how many it takes, drawer: how many are in the drawer (with
             inserts: how many inserts), order: from this number on another is ordered, turn: how often this one was reground, or which corner
             of its inserts is in, guess: true: a typical price that nobody has looked at}}
    life    {"7 steel rough": minutes}      rough | finish | hole: what somebody has said. What nobody said is the page's guess
    tried   {"7 steel": ms}         when a gentler setting was taken for a tool that broke often: what broke before that is not held against it
    by      "cost": programs are chosen by what they cost, not by their time
    events  [{id: ms, t, why: new | worn | chipped | broken, by: {"steel clear": minutes it had cut of that kind}, words: what the tool was called,
             program, line, cut, group, material, run: the run's id, cost: what was lost of the cutter, scrap: what the piece had cost, body: the body
             of a cutter with inserts was gone too, gone: another kind of cutter has its number since}]
  }
"""
from __future__ import annotations

import re
import time

from shop_facts import ShopFacts, _number, _whole

EVENTS = 2000
MONEY = ("new", "insert", "grind")
COUNTS = {"inserts": (1, 40), "corners": (1, 20), "grinds": (0, 50), "drawer": (0, 100000), "order": (0, 100000), "turn": (0, 50)}
NAMES = {"new": "What a new one costs", "insert": "What an insert costs", "grind": "What a regrind costs", "inserts": "How many inserts", "corners": "How many corners", "grinds": "How many regrinds", "drawer": "How many are in the drawer", "order": "The number to order at", "turn": "How often it was reground"}
WHY = ("new", "worn", "chipped", "broken")
LIFE = re.compile(r"\d{1,5} [a-z]{1,20} (?:rough|finish|hole)")
TRIED = re.compile(r"\d{1,5} [a-z]{1,20}")
KIND = re.compile(r"[a-z]{0,20} [a-z]{0,20}")


def _tool(n) -> bool:
    return isinstance(n, str) and n.isdigit() and 0 < int(n) < 100000


def read_tool(said) -> tuple[dict, str]:
    """(what of it can be used, what is wrong with the rest). None: that is taken back"""
    out, wrong = {}, ""
    if not isinstance(said, dict):
        return out, "The prices did not arrive"
    for k in MONEY:
        if k in said:
            if said[k] is None or _number(said[k], 1e6):
                out[k] = said[k]
            else:
                wrong = wrong or f"{NAMES[k]}: a number from 0 on"
    for k, (least, most) in COUNTS.items():
        if k in said:
            if said[k] is None or (_whole(said[k]) and least <= said[k] <= most):
                out[k] = said[k]
            else:
                wrong = wrong or f"{NAMES[k]}: a whole number from {least} to {most}"
    if "guess" in said:
        out["guess"] = True if said["guess"] is True else None
    return out, wrong


def _words(v, most: int = 120) -> str:
    return "".join(c for c in v if c.isprintable())[:most] if isinstance(v, str) else ""


class ToolCosts:
    """facts: the file, and its lock"""

    def __init__(self, facts: ShopFacts):
        self.facts = facts

    def _all(self) -> dict:
        got = self.facts._mine(self.facts._all()).get("costs")
        return got if isinstance(got, dict) else {}

    def _read(self) -> dict:
        got = self._all()
        tools = {n: {k: v for k, v in read_tool(q)[0].items() if v is not None} for n, q in (got.get("tools") if isinstance(got.get("tools"), dict) else {}).items() if _tool(n)}
        life = {k: v for k, v in (got.get("life") if isinstance(got.get("life"), dict) else {}).items() if LIFE.fullmatch(k) and _number(v, 1e5) and v > 0}
        events = [e for e in (got.get("events") if isinstance(got.get("events"), list) else []) if isinstance(e, dict) and _whole(e.get("id")) and _whole(e.get("t")) and e.get("why") in WHY and isinstance(e.get("by"), dict)]
        tried = {k: v for k, v in (got.get("tried") if isinstance(got.get("tried"), dict) else {}).items() if TRIED.fullmatch(k) and _whole(v)}
        return {"tools": {n: q for n, q in tools.items() if q}, "life": life, "tried": tried, "by": "cost" if got.get("by") == "cost" else "", "events": events}

    def said(self) -> dict:
        return self._read()

    def _write(self, now: dict) -> tuple[bool, str]:
        try:
            self.facts._write({**self.facts._mine(self.facts._all()), "costs": {k: v for k, v in now.items() if v}})
        except OSError as e:
            return False, f"Not kept: {e}"
        return True, ""

    def set(self, req: dict, known=None) -> tuple[bool, str]:
        """{tools: {"7": {...}}, life: {"7 steel rough": minutes}, by: "cost" | ""}: changes what is named and leaves the rest; nothing at all when
        something is wrong with it. known: the numbers in the tool table"""
        some, life, new = req.get("tools"), req.get("life"), {}
        for n, q in some.items() if isinstance(some, dict) else ():
            if not _tool(n) or (known is not None and int(n) not in known):
                return False, f"T{str(n)[:6]} is not in the tool table"
            new[n], wrong = read_tool(q)
            if wrong:
                return False, wrong
        for k, v in life.items() if isinstance(life, dict) else ():
            if not (isinstance(k, str) and LIFE.fullmatch(k)) or not (v is None or (_number(v, 1e5) and v > 0)):
                return False, "How long it lasts: minutes, or nothing"
        with self.facts._lock:
            now = self._read()
            for n, q in new.items():
                # (a price that somebody types is no guess any more)
                was = {**now["tools"].get(n, {}), **({"guess": None} if any(k in q for k in MONEY) else {}), **q}
                now["tools"][n] = {k: v for k, v in was.items() if v is not None}
                if not now["tools"][n]:
                    del now["tools"][n]
            for k, v in life.items() if isinstance(life, dict) else ():
                now["life"].pop(k, None)
                if v:
                    now["life"][k] = v
            if isinstance(req.get("tried"), str) and TRIED.fullmatch(req["tried"]):
                now["tried"][req["tried"]] = max([int(time.time() * 1000), *(e["id"] for e in now["events"])])
            if "by" in req:
                now["by"] = "cost" if req["by"] == "cost" else ""
            return self._write(now)

    def swap(self, n: int, req: dict, wear: dict | None, words: str = "", at: float | None = None) -> None:
        """Another cutter like it goes into this number, or this one comes back sharp (req: {why, ground, body, cost, scrap, program, line, cut, group, material, run}):
        one less in the drawer, and what was taken out is written down. wear: its row of ShopFacts.wear() before that. Raises OSError"""
        with self.facts._lock:
            now, why = self._read(), req.get("why") if req.get("why") in WHY else "new"
            q = now["tools"].get(str(n), {})
            with_inserts, turn = bool(q.get("inserts") and q.get("insert") is not None), q.get("turn", 0)
            if with_inserts:              # the next corner; after the last one, and when they broke, a new set
                turn = 0 if why == "broken" or turn + 1 >= q.get("corners", 1) else turn + 1
                takes = 0 if turn else q["inserts"]
            else:
                turn = turn + 1 if req.get("ground") is True else 0
                takes = 0 if turn else 1
            if q:
                q = {**q, "turn": min(turn, 50), **({"drawer": max(0, q["drawer"] - takes)} if "drawer" in q else {})}
                now["tools"][str(n)] = {k: v for k, v in q.items() if k != "turn" or v}
            by = (wear or {}).get("kinds") or {f"{k} ": v for k, v in ((wear or {}).get("by") or {}).items()}
            ms = int((time.time() if at is None else at) * 1000)
            e = {"id": max([ms, *(x["id"] + 1 for x in now["events"])]), "t": n, "why": why, "by": {k: v for k, v in by.items() if KIND.fullmatch(k) and _number(v, 1e9)}, "words": _words(words, 80)}
            for k in ("program", "cut"):
                e[k] = _words(req.get(k))
            for k in ("material", "group"):
                e[k] = req[k] if isinstance(req.get(k), str) and re.fullmatch(r"[a-z]{1,20}", req[k]) else ""
            for k in ("line", "run"):
                e[k] = req[k] if _whole(req.get(k)) and 0 < req[k] < 1e15 else 0
            for k in ("cost", "scrap"):
                e[k] = round(float(req[k]), 2) if _number(req.get(k), 1e6) else 0
            for k in ("body", "ground"):
                e[k] = req.get(k) is True
            now["events"] = [*now["events"], {k: v for k, v in e.items() if v or k in ("by", "t", "id")}][-EVENTS:]
            ok, msg = self._write(now)
            if not ok:
                raise OSError(msg)

    def drop(self, some) -> tuple[bool, str]:
        """What was written down by mistake: this one goes. The minutes of the cutter stay as they are"""
        with self.facts._lock:
            now = self._read()
            left = [e for e in now["events"] if e["id"] != some]
            if len(left) == len(now["events"]):
                return False, "That is not in the list any more"
            now["events"] = left
            return self._write(now)

    def forget(self, some) -> None:
        """Another kind of cutter is in these numbers: what the old one cost, and how long it lasted, says nothing about it"""
        gone = {int(n) for n in some}
        with self.facts._lock:
            now = self._read()
            if not (any(int(n) in gone for n in now["tools"]) or any(int(k.split()[0]) in gone for k in now["life"]) or any(e["t"] in gone and not e.get("gone") for e in now["events"])):
                return
            now["tools"] = {n: q for n, q in now["tools"].items() if int(n) not in gone}
            now["life"] = {k: v for k, v in now["life"].items() if int(k.split()[0]) not in gone}
            now["tried"] = {k: v for k, v in now["tried"].items() if int(k.split()[0]) not in gone}
            now["events"] = [{**e, "gone": True} if e["t"] in gone else e for e in now["events"]]
            ok, msg = self._write(now)
            if not ok:
                raise OSError(msg)
