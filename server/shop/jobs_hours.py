"""When somebody works here: the hours of a day, its breaks, and how many minutes of work there are until a time. Pure functions (test_jobs_hours.py).

  {"from": 480, "to": 1020,     minutes of the day; both None: nobody has said when the day ends (an end that is not after the beginning is on the next day)
   "breaks": [[720, 750]],      in their order
   "alone": False,              the machine may go on cutting while nobody is there
   "weekend": False,            Saturday and Sunday are days like the others
   "vises": 1,                  so many vises alike are on the table
   "zone": 60}                  the shop's clock is so many minutes ahead of the world's: a page says it, the machine's computer often runs on another one

The time line itself is made on the page (page/today/day_times.js), with the same hours. Here they are only for the order: whether a job is ready by the time
it is wanted depends on the breaks and the nights before that. What the machine cuts while nobody is there is not counted here."""
from __future__ import annotations

import math

DAY = 1440
NONE = {"from": None, "to": None, "breaks": [], "alone": False, "weekend": False, "vises": 1, "zone": 0}
AHEAD = 60              # days that are looked at


def _whole(v, least: int, most: int) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and least <= v <= most


def read_hours(raw) -> tuple[dict, str]:
    """(the hours with what of raw can be used, what is wrong with the rest)"""
    raw, out, wrong = raw if isinstance(raw, dict) else {}, {**NONE, "breaks": []}, ""
    a, b = raw.get("from"), raw.get("to")
    if _whole(a, 0, DAY - 1) and _whole(b, 0, DAY) and a != b:
        out.update({"from": a, "to": b})
    elif a is not None or b is not None:
        wrong = "When the work begins and when it ends: two times of the day"
    some = raw.get("breaks") if isinstance(raw.get("breaks"), list) else []
    good = sorted([q[0], q[1]] for q in some[:12] if isinstance(q, (list, tuple)) and len(q) == 2 and _whole(q[0], 0, DAY - 1) and _whole(q[1], 1, DAY) and q[0] < q[1])
    if len(good) < len(some):
        wrong = wrong or "The breaks: from when to when, such as 12:00-12:30"
    for q in good:                              # two that touch are one
        if out["breaks"] and q[0] <= out["breaks"][-1][1]:
            out["breaks"][-1][1] = max(out["breaks"][-1][1], q[1])
        else:
            out["breaks"].append(q)
    for k in ("alone", "weekend"):
        out[k] = raw.get(k) is True
    if "vises" in raw:
        if _whole(raw["vises"], 1, 9):
            out["vises"] = raw["vises"]
        else:
            wrong = wrong or "How many vises alike are on the table: 1 to 9"
    if _whole(raw.get("zone"), -DAY, DAY):
        out["zone"] = raw["zone"]
    return out, wrong


def _shifts(hours: dict, now: float):
    """[from, to] in minutes of the shop's clock, one after the other, without the breaks. Whoever looks at the list today works today, whichever day it is"""
    today = math.floor(now / DAY)
    a, b = (0, DAY) if hours["from"] is None else (hours["from"], hours["to"])
    b += DAY if b <= a else 0
    for d in range(today - 1, today + AHEAD):
        if d != today and not hours["weekend"] and hours["from"] is not None and (d + 3) % 7 >= 5:       # (day 0 was a Thursday)
            continue
        at, end = d * DAY + a, d * DAY + b
        for p, q in sorted((d * DAY + p + m, d * DAY + q + m) for p, q in hours["breaks"] for m in (0, DAY)):
            if q <= at or p >= end:
                continue
            if p > at:
                yield at, p
            at = q
        if at < end:
            yield at, end


def work_until(hours: dict, now: float, then: float) -> float:
    """Minutes of work from now to then, both in seconds since 1970. Below 0: it is over, by so many minutes of the clock"""
    if then <= now or (hours["from"] is None and not hours["breaks"]):
        return (then - now) / 60
    a, b = now / 60 + hours["zone"], then / 60 + hours["zone"]
    if b - a > (AHEAD - 2) * DAY:
        return (then - now) / 60
    return sum(max(0.0, min(q, b) - max(p, a)) for p, q in _shifts(hours, a))
