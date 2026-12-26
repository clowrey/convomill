"""Quotes and invoices: the shop's papers for its customers, kept beside its other settings (page/money/next_papers.js is their page, page/money/paper_html.js prints them).

  GET  /api/papers                 {ok, head: what the shop has said of itself, papers: one line each, the newest first, customers, numbers}
  GET  /api/papers?id=&today=      the same, and "paper": all of that one, with its pictures
  GET  /api/papers?program=        what a page needs of a program of the list to work out its price: {ok, name, sides: [{name, file, many, plate}], material}
  POST /api/papers                 {"action": ...}; all but new, copy and head say the "id" and the "rev" that they are about, and "today", the day where the page is
       head     head: {what is named changes}, first: {quote|invoice: the first number}
       new      kind: quote | invoice, body | copy  id: a new one like it | drop  one that is not finished, or a sample
       save     body: all of what is on it
       finish   it gets its number and its date, and stays as it is from then on
       state    to: sent | accepted | declined (a quote), cancelled (an invoice)
       breakdown  on: is what the shop reckoned with shown below each part (also on a finished one: it changes no price)
       choose   chosen: [which of its numbers, for each part]: what the customer takes of a finished quote
       order    its parts go on today's jobs (jobs.py) | invoice  a new invoice with what was chosen
       paid     sum: cents, at: the day | unpaid  index

Money is whole cents everywhere. What a paper comes to is worked out here and nowhere else (sums()), and share() is the only place that rounds: the page
and what is printed show these numbers.

A paper that is not finished has no number: so none is missing in the row when one is thrown away. Finished, it is kept with the shop's head, its prices and its sums
as they were that day; nothing changes them any more. An invoice is never deleted: a wrong one is cancelled and keeps its number.

Whatever nobody has said yet has a usual value (planner/usual.js): the shop's name, the customer, the days, the words on paying. "usual" says them to the page, which
shows them in grey; "none" typed over one leaves it out. A paper finished while the shop or the customer is made up is a sample: that stands at its foot, its number
is of a row of its own, and it can be thrown away.

The files: papers.json, and beside it a file for each picture, papers_HASH.jpg. What the shop reckons with (minutes, what an hour costs, what is put on top) is in a
part's "own": for the shop's page, and on what is printed only where the paper's "breakdown" says so. A file that can't be read is left alone, and nothing is written over it.
"""
from __future__ import annotations

import base64
import binascii
import hashlib
import json
import math
import os
import re
import threading
import time
from datetime import date, timedelta
from decimal import Decimal
from fractions import Fraction
from pathlib import Path
from typing import Callable

import switches
from usual import usual

FIRST = {"quote": "Q1001", "invoice": "1001"}       # the first numbers, as long as the shop has not said its own
MOST = 10 ** 11                                     # cents
PARTS, STEPS, EXTRAS = 60, 12, 40                   # on one paper
PICTURE = 400_000                                   # bytes of one picture
LINES = {"name": 120, "contact": 200, "tax_no": 80, "tax_name": 40}
TEXTS = {"address": 400, "terms": 3000, "pay": 1500}
SAID = ("name", "address", "contact", "tax_no", "terms", "pay", "logo")      # of the head, what is on a paper
LEFT_OUT = "none"                                   # typed over a usual value: there is to be nothing
PIC = re.compile(r"[0-9a-f]{20}\.(?:png|jpg)")
BEGINS = {b"\x89PNG\r\n\x1a\n": "png", b"\xff\xd8\xff": "jpg"}


class Unreadable(Exception):
    pass


# ------------------------------------------------------------------ money
def share(cents: int, percent) -> int:
    """So many percent of an amount, in whole cents: half a cent and more is a whole one. The only place where a paper's money is rounded"""
    exact = Fraction(Decimal(str(percent))) * cents / 100
    n = (2 * abs(exact) + 1) // 2
    return int(n if exact >= 0 else -n)


def sums(body: dict) -> dict:
    """What it comes to, in cents. {parts: [{many, one, goods, setup, sum}, or None where a price is not said], extras: [{of: what a percentage is of, sum}], net,
    tax: None: there is none, total}. Of a part with several numbers the picked one counts. A percentage is of all that stands above it"""
    parts, net = [], 0
    for p in body["parts"]:
        step = p["steps"][p["pick"]] if p["steps"] else None
        if step is None or step["one"] is None:
            parts.append(None)
            continue
        goods = step["many"] * step["one"]
        parts.append({"many": step["many"], "one": step["one"], "goods": goods, "setup": p["setup"], "sum": goods + p["setup"]})
        net += goods + p["setup"]
    extras = []
    for x in body["extras"]:
        of, s = net, share(net, x["percent"]) if x["percent"] is not None else x["sum"] or 0
        s = -s if x["less"] else s
        extras.append({"of": of, "sum": s})
        net += s
    tax = None if body["tax_rate"] is None else share(net, body["tax_rate"])
    return {"parts": parts, "extras": extras, "net": net, "tax": tax, "total": net + (tax or 0)}


# ------------------------------------------------------------------ what a page says, as far as it makes sense
def _number(v, least: float, most: float) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and least <= v <= most


def _whole(v, least: int, most: int) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and least <= v <= most


def _line(v, most: int) -> str:
    return re.sub(r"[\s\x00-\x1f\x7f]+", " ", v).strip()[:most] if isinstance(v, str) else ""


def _text(v, most: int) -> str:
    return re.sub(r"[\x00-\x09\x0b-\x1f\x7f]+", " ", v.replace("\r\n", "\n")).strip()[:most] if isinstance(v, str) else ""


def _day(v) -> str:
    try:
        return date.fromisoformat(v).isoformat() if isinstance(v, str) and re.fullmatch(r"\d{4}-\d\d-\d\d", v) else ""
    except ValueError:
        return ""


def _sign(v) -> str:
    v = _line(v, 6)
    return v if v and not re.search(r"\d", v) else "$"


def _list(raw: dict, key: str) -> list:
    return raw[key] if isinstance(raw.get(key), list) else []


def _own(v) -> dict | None:
    """What the shop reckoned with: numbers only"""
    if not isinstance(v, dict):
        return None
    out = {k: v[k] for k in ("hour", "setup", "next", "percent", "change", "per", "pounds") if _number(v.get(k), 0, 1e9)}
    out["guess"] = v.get("guess") is True
    out["sides"] = [{"minutes": s["minutes"], "changes": s["changes"], "many": s["many"], "plate": s.get("plate") is True, **{k: s[k] for k in ("turns", "jaws", "stays") if _whole(s.get(k), 1, 1000)}, **({"tools": s["tools"]} if _number(s.get("tools"), 0, 1e6) and s["tools"] else {})} for s in _list(v, "sides")[:20]
                    if isinstance(s, dict) and _number(s.get("minutes"), 0, 1e6) and _number(s.get("changes"), 0, 1e6) and _whole(s.get("many"), 1, 100000)]
    return out if out["sides"] else None


def read_body(raw, picture: Callable[[str], str] = lambda v: "") -> tuple[dict, str]:
    """(what is on it, what is wrong with it). picture: a data: address or a name -> its name, or ''"""
    raw, wrong = raw if isinstance(raw, dict) else {}, ""
    who = raw["customer"] if isinstance(raw.get("customer"), dict) else {}
    out = {"customer": {"name": _line(who.get("name"), 160), "address": _text(who.get("address"), 400), "tax_no": _line(who.get("tax_no"), 80)}, "ref": _line(raw.get("ref"), 120),
           "date": _day(raw.get("date")), "until": _day(raw.get("until")), "sign": _sign(raw.get("sign")), "text": _text(raw.get("text"), 3000), "parts": [], "extras": [],
           "tax_name": _line(raw.get("tax_name"), LINES["tax_name"]), "tax_rate": None, "breakdown": raw.get("breakdown") is True}
    parts, extras = _list(raw, "parts"), _list(raw, "extras")
    if len(parts) > PARTS or len(extras) > EXTRAS or any(len(_list(p, "steps")) > STEPS for p in parts if isinstance(p, dict)):
        wrong = f"At the most {PARTS} parts, {STEPS} numbers for each, and {EXTRAS} other lines"
    for p in parts[:PARTS]:
        p = p if isinstance(p, dict) else {}
        name, steps = _line(p.get("name"), 160), []
        for s in _list(p, "steps")[:STEPS]:
            one = s.get("one") if isinstance(s, dict) else ""
            if not (one is None or _whole(one, 0, MOST)) or not _whole(s.get("many"), 1, 1_000_000):
                wrong = wrong or f"{name or 'A part'}: how many is a whole number from 1 on, and the price an amount"
                continue
            steps.append({"many": s["many"], "one": one, "hand": s.get("hand") is True})
        setup = 0 if p.get("setup") is None else p["setup"]
        if not _whole(setup, 0, MOST):
            setup, wrong = 0, wrong or f"{name or 'A part'}: what the set-up costs is an amount"
        out["parts"].append({"name": name, "program": _line(p.get("program"), 160), "picture": picture(p["picture"]) if isinstance(p.get("picture"), str) else "", "size": _line(p.get("size"), 120), "material": _line(p.get("material"), 120), "note": _text(p.get("note"), 1000),
                             "steps": steps, "pick": p["pick"] if _whole(p.get("pick"), 0, max(0, len(steps) - 1)) else 0, "setup": setup, "own": _own(p.get("own"))})
    for x in extras[:EXTRAS]:
        x = x if isinstance(x, dict) else {}
        cents, percent = x.get("sum"), x.get("percent")
        if not (cents is None or _whole(cents, 0, MOST)) or not (percent is None or _number(percent, 0, 1000)):
            cents, percent, wrong = None, None, wrong or f"{_line(x.get('text'), 60) or 'A line'}: an amount, or a percentage"
        out["extras"].append({"text": _line(x.get("text"), 200), "less": x.get("less") is True, "sum": cents if percent is None else None, "percent": percent})
    if raw.get("tax_rate") is not None:
        if _number(raw["tax_rate"], 0, 100):
            out["tax_rate"] = raw["tax_rate"]
        else:
            wrong = wrong or "The tax: a percentage from 0 to 100"
    return out, wrong


def _days(head: dict, kind: str) -> int | None:
    """How long one is valid or has to be paid in; None: nothing is said about it on it"""
    v = head.get(f"days_{kind}", usual("paper", f"days_{kind}"))
    return v if _whole(v, 0, 3650) else None


def usual_head(head: dict) -> dict:
    """What stands on a paper where the shop has said nothing"""
    days = _days(head, "invoice")
    return {"name": usual("paper", "shop"), "terms": usual("paper", "terms").format(days=days) if days else usual("paper", "terms_at_once"), "pay": usual("paper", "pay")}


def head_of(head: dict) -> dict:
    """The head as it stands on a paper"""
    out = {**usual_head(head), **{k: head[k] for k in SAID if k in head}}
    return {k: v for k, v in out.items() if k == "name" or str(v).lower() != LEFT_OUT}


def sample_of(body: dict, head: dict) -> str:
    """What is made up on it and has to be the shop's own before anybody gets it, or ''"""
    some = [t for t, there in (("your shop's name", head.get("name")), ("the customer's name", body["customer"]["name"])) if not there]
    return f"Sample: put in {' and '.join(some)}" if some else ""


def filled(body: dict) -> dict:
    """What has no name gets its usual one, and an empty line is none"""
    for i, p in enumerate(body["parts"]):
        p["name"] = p["name"] or f"{usual('paper', 'part')} {i + 1}"
    body["extras"] = [{**x, "text": x["text"] or ("Discount" if x["less"] else "Extra")} for x in body["extras"] if x["text"] or x["sum"] is not None or x["percent"] is not None]
    return body


def lacks(body: dict) -> str:
    """Why it can't be finished yet, or ''"""
    if not body["parts"] and not body["extras"]:
        return "There is nothing on it yet"
    for p in body["parts"]:
        if not p["steps"] or any(s["one"] is None for s in p["steps"]):
            return f"What {p['name']} costs is not said"
    return "It comes to less than nothing" if sums(body)["total"] < 0 else ""


def bump(no: str) -> str:
    """The number after this one: '1001' -> '1002', '2026-099' -> '2026-100'"""
    m = re.fullmatch(r"(.*?)([0-9]+)", no)
    return f"{m[1]}{int(m[2]) + 1:0{len(m[2])}d}"


class Papers:
    """path(): asked each time, since it can change under it. jobs(): today's jobs; programs(): the files of the list of programs"""

    def __init__(self, path: Callable[[], Path], jobs: Callable = lambda: None, programs: Callable[[], list[Path]] = lambda: []):
        self.path, self._jobs, self._programs = path, jobs, programs
        self._lock = threading.RLock()
        self._had: tuple = (None, None)

    # ------------------------------------------------------------------ the files
    def _now(self) -> dict:
        path = self.path()
        try:
            st = path.stat()
        except FileNotFoundError:
            return {"head": {}, "next": 1, "first": {}, "last": {}, "papers": []}
        stamp = (str(path), st.st_mtime_ns, st.st_size)
        if self._had[0] != stamp:
            try:
                got = json.loads(path.read_text(encoding="utf-8"))
                if not isinstance(got, dict) or not all(isinstance(got.get(k), t) for k, t in (("head", dict), ("next", int), ("first", dict), ("last", dict), ("papers", list))):
                    raise ValueError("there are no papers in it")
            except (OSError, ValueError, RecursionError) as e:
                raise Unreadable(f"Your quotes and invoices can't be read, so nothing is changed: {path.name}: {e}") from e
            self._had = (stamp, got)
        return json.loads(json.dumps(self._had[1]))

    def _write(self, now: dict) -> None:
        path = self.path()
        path.parent.mkdir(parents=True, exist_ok=True)
        self._put(path, json.dumps(now, separators=(",", ":")).encode("utf-8"))
        self._had = (None, None)
        used = {p["picture"] for q in now["papers"] for p in q["body"]["parts"]} | {now["head"].get("logo")} | {q["head"].get("logo") for q in now["papers"] if q.get("head")}
        for f in path.parent.glob(f"{path.stem}_*"):
            name = f.name[len(path.stem) + 1:]
            if PIC.fullmatch(name) and name not in used:
                f.unlink(missing_ok=True)

    @staticmethod
    def _put(path: Path, data: bytes) -> None:
        """Whole, or not at all, and for its owner alone to read: customers are in it"""
        new = path.with_name(f"{path.name}.new")
        new.unlink(missing_ok=True)
        with os.fdopen(os.open(new, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        new.replace(path)

    def _picture_file(self, name: str) -> Path:
        path = self.path()
        return path.with_name(f"{path.stem}_{name}")

    def _keep(self, said: str) -> str:
        """A picture as a page sends it, or the name it has here -> its name; '': it is none"""
        if PIC.fullmatch(said):
            return said if self._picture_file(said).is_file() else ""
        m = re.match(r"data:image/(?:png|jpeg);base64,", said)
        if not m or len(said) > 2 * PICTURE:
            return ""
        try:
            data = base64.b64decode(said[m.end():], validate=True)
        except (binascii.Error, ValueError):
            return ""
        end = next((e for k, e in BEGINS.items() if data.startswith(k)), "")
        if not end or len(data) > PICTURE:
            return ""
        name = f"{hashlib.sha256(data).hexdigest()[:20]}.{end}"
        f = self._picture_file(name)
        if not f.is_file():
            f.parent.mkdir(parents=True, exist_ok=True)
            self._put(f, data)
        return name

    def _shown(self, name: str) -> str:
        try:
            return f"data:image/{'png' if name.endswith('.png') else 'jpeg'};base64,{base64.b64encode(self._picture_file(name).read_bytes()).decode('ascii')}" if PIC.fullmatch(name) else ""
        except OSError:
            return ""

    # ------------------------------------------------------------------ what a page gets
    @staticmethod
    def _dated(q: dict, head: dict, today: str) -> dict:
        """The dates as they stand on it. While it is not finished, one that nobody has said is today, or so many days after it"""
        at, until, days = q["body"]["date"], q["body"]["until"], _days(head, q["kind"])
        if q["state"] == "draft":
            at = at or today
            until = until or ((date.fromisoformat(at) + timedelta(days=days)).isoformat() if days is not None else "")
        return {"date": at, "until": until}

    def _facts(self, q: dict, head: dict, today: str) -> dict:
        s, paid = q.get("sums") or sums(q["body"]), sum(p["sum"] for p in q["paid"])
        return {**self._dated(q, head, today), "sample": sample_of(q["body"], head) if q["state"] == "draft" else q.get("sample", ""), "who": q["body"]["customer"]["name"] or usual("paper", "customer"), "sums": s, "paid_sum": paid, "open": s["total"] - paid if q["kind"] == "invoice" and q["state"] == "sent" else 0}

    def _row(self, q: dict, head: dict, today: str) -> dict:
        f, b = self._facts(q, head, today), q["body"]
        return {**{k: q[k] for k in ("id", "kind", "state", "no", "from")}, "customer": f["who"], "sample": bool(f["sample"]), "ref": b["ref"], "date": f["date"], "until": f["until"], "sign": b["sign"], "net": f["sums"]["net"], "tax_name": b["tax_name"], "tax_rate": b["tax_rate"],
                "tax": f["sums"]["tax"], "total": f["sums"]["total"], "paid": f["paid_sum"], "open": f["open"], "parts": [p["name"] for p in b["parts"]]}

    def _full(self, q: dict, now: dict, today: str) -> dict:
        head = q.get("head") or head_of(now["head"])
        names = {p["picture"] for p in q["body"]["parts"]} | {head.get("logo", "")}
        return {**{k: q[k] for k in ("id", "rev", "kind", "state", "no", "from", "body", "chosen", "ordered", "paid")}, "head": head, **self._facts(q, now["head"], today),
                "invoices": [{"id": p["id"], "no": p["no"], "state": p["state"]} for p in now["papers"] if p["from"] == q["id"]], "pictures": {n: self._shown(n) for n in names if n}}

    def _all(self, now: dict, today: str, wanted: int = 0) -> dict:
        customers: dict[str, dict] = {}
        newest, head = sorted(now["papers"], key=lambda q: -q["id"]), now["head"]
        for q in newest:
            if q["body"]["customer"]["name"]:
                customers.setdefault(q["body"]["customer"]["name"].lower(), q["body"]["customer"])
        q = next((q for q in newest if q["id"] == wanted), None)
        return {"ok": True, "message": "", "head": {**head, "logo": self._shown(head.get("logo", ""))}, "usual": {**usual_head(head), "days_quote": usual("paper", "days_quote"), "days_invoice": usual("paper", "days_invoice")}, "papers": [self._row(q, head, today) for q in newest], "customers": list(customers.values()),
                "numbers": {k: {"next": bump(now["last"][k]) if now["last"].get(k) else now["first"].get(k, FIRST[k]), "begun": bool(now["last"].get(k))} for k in FIRST}, "paper": self._full(q, now, today) if q else None}

    def says(self, wanted="", today="") -> dict:
        try:
            with self._lock:
                return self._all(self._now(), _day(today) or date.today().isoformat(), int(wanted) if re.fullmatch(r"[0-9]{1,9}", str(wanted)) else 0)
        except (Unreadable, OSError) as e:
            return {"ok": False, "message": str(e)}

    def program(self, name: str) -> dict:
        """A program of the list and those for its other sides, for a page that works out what they cost (page/money/quote_parts.js)"""
        jobs = self._jobs()
        got = jobs.sides_of(name) if jobs is not None else None
        return got or {"ok": False, "message": f"{name} is not in the library"}

    # ------------------------------------------------------------------ what somebody does
    def action(self, req) -> dict:
        req = req if isinstance(req, dict) else {}
        today = _day(req.get("today")) or date.today().isoformat()
        try:
            with self._lock:
                now = self._now()
                ok, msg, wanted = self._act(now, req, today)
                if ok:
                    try:
                        self._write(now)
                    except OSError as e:
                        ok, msg = False, f"Not kept: {e}"
                return {**self._all(self._now(), today, wanted), "ok": ok, "message": msg}
        except (Unreadable, OSError) as e:
            return {"ok": False, "message": str(e)}

    @staticmethod
    def _new(now: dict, kind: str, body: dict, of: int = 0) -> int:
        i = now["next"]
        now["next"] += 1
        now["papers"].append({"id": i, "rev": 1, "kind": kind, "state": "draft", "no": "", "from": of, "body": body, "chosen": [], "ordered": [], "paid": [], "made": int(time.time())})
        return i

    def _act(self, now: dict, req: dict, today: str) -> tuple[bool, str, int]:
        act, i = req.get("action"), req["id"] if _whole(req.get("id"), 1, 10 ** 9) else 0
        if act == "head":
            return (*self._head(now, req), i)
        if act == "new":
            if req.get("kind") not in FIRST:
                return False, "A quote or an invoice?", 0
            said = req["body"] if isinstance(req.get("body"), dict) else {}
            body, wrong = read_body({**{k: now["head"].get(k) for k in ("tax_name", "tax_rate")}, **said}, self._keep)
            return (False, wrong, 0) if wrong else (True, "", self._new(now, req["kind"], body))
        q = next((q for q in now["papers"] if q["id"] == i), None)
        if q is None:
            return False, "That one is not there any more", 0
        if act == "copy":
            return True, "", self._new(now, q["kind"], {**json.loads(json.dumps(q["body"])), "date": "", "until": ""})
        if req.get("rev") != q["rev"]:
            return False, "It was changed on another page meanwhile. This is how it is now", i
        q["rev"] += 1
        if act in ("save", "finish", "drop"):
            if q["state"] != "draft" and not (act == "drop" and q.get("sample")):
                return False, f"{q['no']} is finished and stays as it is. Copy it as a new one", i
            if act == "drop":
                now["papers"].remove(q)
                return True, "It is thrown away", 0
            if act == "finish":
                return (*self._finish(now, q, today), i)
            q["body"], wrong = read_body(req.get("body"), self._keep)
            return not wrong, wrong, i
        if act == "breakdown":
            q["body"]["breakdown"] = req.get("on") is True
            return True, "", i
        if q["state"] == "draft":
            return False, "Finish it first", i
        if act == "state":
            return (*self._state(now, q, req.get("to")), i)
        if q["kind"] == "quote" and act == "choose":
            return (*self._choose(q, req.get("chosen")), i)
        if q["kind"] == "quote" and act == "order":
            return (*self._order(q), i)
        if q["kind"] == "quote" and act == "invoice":
            body = json.loads(json.dumps(q["body"]))
            for p, c in zip(body["parts"], q["chosen"]):
                p.update(steps=[p["steps"][c]], pick=0)
            q["state"] = "accepted"
            return True, "", self._new(now, "invoice", {**body, "date": "", "until": ""}, i)
        if q["kind"] == "invoice" and act in ("paid", "unpaid"):
            return (*self._paid(q, act, req, today), i)
        return False, f"unknown action '{act}'", i

    def _head(self, now: dict, req: dict) -> tuple[bool, str]:
        said, head = req["head"] if isinstance(req.get("head"), dict) else {}, now["head"]
        head.update({k: _line(said[k], n) for k, n in LINES.items() if k in said})
        head.update({k: _text(said[k], n) for k, n in TEXTS.items() if k in said})
        if "logo" in said:
            head["logo"] = self._keep(said["logo"]) if isinstance(said["logo"], str) else ""
            if said["logo"] and not head["logo"]:
                return False, "That picture can't be used: take a PNG or a JPEG"
        for k in ("days_quote", "days_invoice"):
            if k in said:
                if said[k] not in (None, LEFT_OUT) and not _whole(said[k], 0, 3650):
                    return False, "How many days: a whole number"
                head[k] = said[k]
        if "tax_rate" in said:
            if said["tax_rate"] is not None and not _number(said["tax_rate"], 0, 100):
                return False, "The tax: a percentage from 0 to 100"
            head["tax_rate"] = said["tax_rate"]
        for k, v in req["first"].items() if isinstance(req.get("first"), dict) else ():
            v, last = _line(v, 20), now["last"].get(k)
            if k not in FIRST or (last and v == bump(last)):
                continue
            if last:
                return False, f"The row has begun and goes on from {last}, so that no number is missing in it"
            if not re.search(r"[0-9]$", v):
                return False, "The first number ends with a digit, such as 1001 or 2027-001"
            now["first"][k] = v
        now["head"] = {k: v for k, v in head.items() if v not in ("", None)}
        return True, ""

    def _finish(self, now: dict, q: dict, today: str) -> tuple[bool, str]:
        kind, body = q["kind"], q["body"]
        why = lacks(filled(body))
        if why:
            return False, why
        body.update(self._dated(q, now["head"], today))
        if body["until"] and body["until"] < body["date"]:
            return False, "It would be valid until a day before its own date" if kind == "quote" else "It would be due before its own date"
        sample = sample_of(body, now["head"])
        row = "sample" if sample else kind
        last = now["last"].get(row)
        now["last"][row] = q["no"] = bump(last) if last else "SAMPLE-1" if sample else now["first"].get(kind, FIRST[kind])
        q.update(state="sent", sample=sample, head=head_of(now["head"]), sums=sums(body), chosen=[p["pick"] for p in body["parts"]])
        return True, f"It is {kind} {q['no']} now"

    @staticmethod
    def _state(now: dict, q: dict, to) -> tuple[bool, str]:
        if q["kind"] == "quote" and to in ("sent", "accepted", "declined"):
            if to != "accepted" and any(p["from"] == q["id"] and p["state"] != "cancelled" for p in now["papers"]):
                return False, "There is an invoice for it already"
            q["state"] = to
            return True, ""
        if q["kind"] == "invoice" and to == "cancelled" and q["state"] == "sent":
            if q["paid"]:
                return False, "Something was paid on it. Take that off first"
            q["state"] = to
            return True, f"{q['no']} is cancelled, and keeps its number"
        return False, "That can't be done with it"

    @staticmethod
    def _choose(q: dict, said) -> tuple[bool, str]:
        parts = q["body"]["parts"]
        if not isinstance(said, list) or len(said) != len(parts) or not all(_whole(c, 0, len(p["steps"]) - 1) for c, p in zip(said, parts)):
            return False, "How many does the customer take?"
        if switches.DAY_LIST and any(said[k] != q["chosen"][k] for k in q["ordered"]):
            return False, "That part is on today's jobs already: change there how many are wanted"
        q["chosen"] = said
        return True, ""

    def _order(self, q: dict) -> tuple[bool, str]:
        jobs, there, done, without = self._jobs(), self._programs(), [], []
        for k, (p, c) in enumerate(zip(q["body"]["parts"], q["chosen"])):
            if k in q["ordered"]:
                continue
            some = [f.name for f in there if p["program"] and f.stem.lower() == Path(p["program"]).stem.lower()]
            file = p["program"] if p["program"] in some else some[0] if some else ""
            r = jobs.action({"action": "add", "name": file, "many": p["steps"][c]["many"]}) if jobs is not None and file else {"ok": False, "message": "it has no program in the list"}
            if r["ok"]:
                q["ordered"].append(k)
                done.append(p["name"])
            else:
                without.append(f"{p['name']}: {r['message']}")
        if not done:
            return False, "Not on today's jobs: " + ", ".join(without) if without else "All of it is on today's jobs already"
        q["state"] = "accepted"
        return True, f"On today's jobs: {', '.join(done)}" + (f". Not on them: {', '.join(without)}" if without else "")

    @staticmethod
    def _paid(q: dict, act: str, req: dict, today: str) -> tuple[bool, str]:
        if q["state"] != "sent":
            return False, "It is cancelled"
        if act == "unpaid":
            if not _whole(req.get("index"), 0, len(q["paid"]) - 1):
                return False, "That is not there any more"
            q["paid"].pop(req["index"])
            return True, ""
        left = q["sums"]["total"] - sum(p["sum"] for p in q["paid"])
        if not _whole(req.get("sum"), 1, MOST):
            return False, "What was paid: an amount"
        if req["sum"] > left:
            return False, "That is more than is still open"
        q["paid"].append({"at": _day(req.get("at")) or today, "sum": req["sum"]})
        return True, f"{q['no']} is paid" if req["sum"] == left else ""
