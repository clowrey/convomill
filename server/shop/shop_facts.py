"""What only the shop can say, kept for the page: what its work costs (page/money/next_price.js), and since when a cutter is in use and how long
one is good for (page/tools/next_wear.js). The minutes themselves are the run log's (run_log.py); here is only what it can't know.

One JSON file beside the service's other settings, by the tool table it goes with. A price is in this file and nowhere else: not in a
program or what is kept with it, not in a .millpart, not in a log.

  {table: {"price": {...}, "tools": {"7": {...}}, "upto": 1766500000000}}
  price   sign ("$"), hour (what an hour costs), setup (minutes for a side), next (minutes to clamp another block), percent (on top),
          per {material: [price, "lb" | "kg"]}, parts {a first program's name: {many: wanted, weight: [of its block, "lb" | "kg"]}}
  tools   since: ms since 1970, when it went in; after: the id of the last run before that, none up to it is counted (not by the time: a
          clock can go back); new: somebody said that it was a new one; skip: [a run's id, minutes it had cut by then]; good: minutes
          one is good for; old: {material: minutes} of runs that left the log, kinds: the same by {"steel clear": minutes}
  costs   what the tools cost: tool_costs.py
  upto    the id of the last run that is in "old"
  shelf, first: the pieces on the shelf, and the first set-up (shop_shelf.py)
"""
from __future__ import annotations

import json
import math
import re
import sys
import threading
import time
from pathlib import Path
from typing import Callable

PARTS = 1000            # parts whose number is remembered
MOST = {"hour": 1e5, "setup": 1e4, "next": 1e3, "percent": 1e3}
WORDS = {"hour": "What an hour costs", "setup": "The minutes to set up a side", "next": "The minutes to clamp another block", "percent": "The percentage on top"}


def _number(v, most: float, least: float = 0.0) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and least <= v <= most


def _by_weight(v) -> bool:
    return isinstance(v, (list, tuple)) and len(v) == 2 and _number(v[0], 1e6) and v[1] in ("lb", "kg")


def _name(k) -> bool:
    return isinstance(k, str) and 0 < len(k) <= 120 and k.isprintable()


def _whole(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def read_price(said) -> tuple[dict, str]:
    """(what of it can be used, what is wrong with the rest). None for a value: it is taken back."""
    out, wrong = {}, ""
    if not isinstance(said, dict):
        return out, "The prices did not arrive"
    for k, most in MOST.items():
        if k in said:
            if said[k] is None or _number(said[k], most):
                out[k] = said[k]
            else:
                wrong = wrong or f"{WORDS[k]}: a number from 0 to {most:.0f}"
    if "sign" in said:
        sign = said["sign"].strip() if isinstance(said["sign"], str) else ""
        if said["sign"] is None or (0 < len(sign) <= 6 and sign.isprintable() and not re.search(r"\d", sign)):
            out["sign"] = sign or None
        else:
            wrong = wrong or "The currency: up to 6 letters or signs, such as $ or EUR"
    for k, v in said["per"].items() if isinstance(said.get("per"), dict) else ():
        if _name(k) and (v is None or _by_weight(v)):
            out.setdefault("per", {})[k] = list(v) if v else None
        else:
            wrong = wrong or "What a material costs: a number, by the pound or the kilogram"
    for k, v in said["parts"].items() if isinstance(said.get("parts"), dict) else ():
        many, weight = (v.get("many"), v.get("weight")) if isinstance(v, dict) else (0, 0)
        if _name(k) and (many is None or (_whole(many) and 1 <= many <= 100000)) and (weight is None or _by_weight(weight)):
            out.setdefault("parts", {})[k] = {q: (list(v[q]) if q == "weight" and v[q] else v[q]) for q in ("many", "weight") if q in v}
        else:
            wrong = wrong or "How many are wanted: a whole number from 1 on"
    return out, wrong


class ShopFacts:
    """path() and table(): asked each time, since both can change under it."""

    def __init__(self, path: Callable[[], Path], table: Callable[[], str]):
        self._path, self._table = path, table
        self._lock = threading.RLock()

    def _all(self) -> dict:
        try:
            got = json.loads(self._path().read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}
        return got if isinstance(got, dict) else {}

    def _mine(self, kept: dict) -> dict:
        got = kept.get(self._table())
        return got if isinstance(got, dict) else {}

    def _write(self, mine: dict) -> None:
        kept = self._all()
        kept[self._table()] = mine
        path = self._path()
        path.parent.mkdir(parents=True, exist_ok=True)
        new = path.with_name(f"{path.name}.new")
        new.write_text(json.dumps(kept), encoding="utf-8")
        new.replace(path)

    # ---- for what else is kept in it (shop_shelf.py)
    @property
    def lock(self):
        return self._lock

    def mine(self) -> dict:
        return self._mine(self._all())

    def keep(self, **said) -> None:
        self._write({**self.mine(), **said})

    # ------------------------------------------------------------------ what the work costs
    def price(self) -> dict:
        got = read_price(self._mine(self._all()).get("price") or {})[0]
        return {k: v for k, v in got.items() if v is not None}

    def set_price(self, said) -> tuple[bool, str]:
        """Changes what is named in it and leaves the rest"""
        new, wrong = read_price(said)
        if wrong:
            return False, wrong
        with self._lock:
            mine, now = self._mine(self._all()), self.price()
            for k in ("per", "parts"):
                some = now.get(k, {})
                for name, v in new.pop(k, {}).items():
                    was = some.pop(name, None)          # (the one that was changed last is the last to be forgotten)
                    v = {q: x for q, x in {**(was or {}), **v}.items() if x is not None} if k == "parts" else v
                    if v:
                        some[name] = v
                now[k] = dict(list(some.items())[-PARTS:])
            now.update(new)
            try:
                self._write({**mine, "price": {k: v for k, v in now.items() if v not in (None, {})}})
            except OSError as e:
                return False, f"Not kept: {e}"
        return True, ""

    # ------------------------------------------------------------------ how long a tool has been cutting
    @staticmethod
    def _tools(mine: dict) -> dict:
        got = mine.get("tools")
        return {k: v for k, v in got.items() if isinstance(v, dict)} if isinstance(got, dict) else {}

    @staticmethod
    def _of(run: dict, one: dict, tool: dict) -> float:
        """The minutes of this tool in a run that count for the cutter that is in it now"""
        cut, after = one.get("cut"), tool.get("after")
        if not _number(cut, 1e6):
            return 0.0
        if not _number(after, 1e15) or run["id"] > after:
            return float(cut)
        skip = tool.get("skip")
        return max(0.0, cut - skip[1]) if isinstance(skip, list) and len(skip) == 2 and skip[0] == run["id"] and _number(skip[1], 1e6) else 0.0

    def _add(self, tools: dict, sums: dict, rows, sim: bool, upto: int, kinds: dict) -> None:
        for r in rows:
            if r["id"] <= upto or bool(r.get("sim")) != sim:          # what a simulated machine did wears no cutter
                continue
            for one in r["tools"]:
                n = one.get("t") if isinstance(one, dict) else None
                if not _whole(n) or n <= 0:
                    continue
                m = self._of(r, one, tools.get(str(n), {}))
                if m > 0:
                    by, of = sums.setdefault(n, {}), r["material"] if isinstance(r.get("material"), str) else ""
                    by[of] = round(by.get(of, 0.0) + m, 2)
                    work = one.get("work") if isinstance(one.get("work"), dict) else {}
                    for kind, share in (work or {"": 1}).items():
                        if _number(share, 1):
                            mine = kinds.setdefault(n, {})
                            mine[f"{of} {kind}"] = round(mine.get(f"{of} {kind}", 0.0) + m * share, 3)

    def wear(self, rows, sim: bool = False) -> dict:
        """rows: the run log's. {tool: {cut: minutes, by: {material, "": not known: minutes}, good, since (s since 1970, 0: from the first run on), new,
        kinds: {"steel clear": minutes}, where the kind of work is known of some of them}}"""
        mine = self._mine(self._all())
        tools, sums, kinds = self._tools(mine), {}, {}
        for n, q in tools.items():
            if n.isdigit() and isinstance(q.get("old"), dict):
                sums[int(n)] = {str(k): float(v) for k, v in q["old"].items() if _number(v, 1e9)}
                kinds[int(n)] = {str(k): float(v) for k, v in (q["kinds"] if isinstance(q.get("kinds"), dict) else {f"{k} ": v for k, v in q["old"].items()}).items() if _number(v, 1e9)}
        self._add(tools, sums, rows, sim, mine.get("upto") if _whole(mine.get("upto")) else 0, kinds)
        out = {}
        for n in sorted({*sums, *(int(k) for k in tools if k.isdigit())}):
            q, by = tools.get(str(n), {}), sums.get(n, {})
            good, new = q["good"] if _number(q.get("good"), 1e5) else 0, q.get("new") is True
            if by or good or new:
                out[n] = {"cut": round(sum(by.values()), 2), "by": by, "good": good, "since": int(q["since"] / 1000) if _number(q.get("since"), 1e15) else 0, "new": new,
                          **({"kinds": kinds[n]} if any(not k.endswith(" ") for k in kinds.get(n, {})) else {})}
        return out

    def begin(self, some, new: bool, last: int = 0, run: dict | None = None, now: float | None = None) -> None:
        """Another cutter is in these numbers: each starts at 0. new: somebody said it is a new one, and how long one is good for stays;
        else it is another kind of cutter, and nothing is known of it. last: the id of the newest run so far. run: {id, tools: {number: minutes}},
        one that may still go on"""
        with self._lock:
            mine = self._mine(self._all())
            tools = self._tools(mine)
            for n in some:
                was = tools.get(str(n), {})
                tools[str(n)] = {"since": int((time.time() if now is None else now) * 1000), "after": last, **({"new": True, **({"good": was["good"]} if was.get("good") else {})} if new else {}),
                                 **({"skip": [run["id"], round(run["tools"].get(n, 0.0), 2)]} if run else {})}
            self._write({**mine, "tools": tools})

    def good_for(self, n: int, minutes) -> tuple[bool, str]:
        if minutes is not None and not _number(minutes, 1e5):
            return False, "How long it is good for: minutes, or nothing"
        with self._lock:
            mine = self._mine(self._all())
            tools = self._tools(mine)
            q = {k: v for k, v in tools.get(str(n), {}).items() if k != "good"}
            tools[str(n)] = {**q, **({"good": minutes} if minutes else {})}
            if not tools[str(n)]:
                del tools[str(n)]
            try:
                self._write({**mine, "tools": tools})
            except OSError as e:
                return False, f"Not kept: {e}"
        return True, ""

    def fold(self, rows, sim: bool = False) -> None:
        """These runs, the oldest, leave the log: their minutes stay"""
        try:
            with self._lock:
                mine = self._mine(self._all())
                tools, sums, kinds, upto = self._tools(mine), {}, {}, mine.get("upto") if _whole(mine.get("upto")) else 0
                self._add(tools, sums, rows, sim, upto, kinds)
                for n, by in sums.items():
                    q = tools.setdefault(str(n), {})
                    old = q["old"] if isinstance(q.get("old"), dict) else {}
                    was = q["kinds"] if isinstance(q.get("kinds"), dict) else {f"{k} ": m for k, m in old.items()}
                    q["old"] = {**old, **{k: round((old.get(k) or 0.0) + m, 2) for k, m in by.items()}}
                    if any(not k.endswith(" ") for k in {**was, **kinds.get(n, {})}):
                        q["kinds"] = {**was, **{k: round((was.get(k) or 0.0) + m, 3) for k, m in kinds.get(n, {}).items()}}
                self._write({**mine, "tools": tools, "upto": max([upto, *(r["id"] for r in rows)])})
        except (OSError, ValueError, KeyError, TypeError) as e:
            print(f"[shop] the minutes of {len(rows)} old runs are not counted any more: {e}", file=sys.stderr)
