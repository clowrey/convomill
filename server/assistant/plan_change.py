"""change_plan: how the loaded part is cut, changed in words: "drill all of them with one end mill", "hold it in clamps", "no spotting", "three of them".

The part stays as it is. What is asked for is held against the list of cuts that is kept with the program (what each cut could be made with, the sizes of its holes, how it is
held), and refused in plain words when it can't be. What is left is held for the page, which chooses it in its own list and makes the program again (page/assistant/next_plan.js).
simple() reads the commonest of these sentences without an AI."""
from __future__ import annotations

import itertools
import re
import time
from typing import Any

HELD_S = 900
_ids = itertools.count(1)
WAYS = {"least_time": ("", "what takes the least time"), "drills": ("drills", "a drill for each size of hole"), "mill": ("mill", "one end mill for all plain holes"),
        "few": ("few", "the fewest tool changes"), "quick": ("quick", "the quickest cutting")}
HOLES = ("drill", "bore", "plunge", "ream", "tap", "thread", "npt")
KINDS = {"holes": HOLES, "pockets": ("pocket", "rest", "walls"), "slots": ("pocket", "rest", "walls"), "outside": ("outline", "trim", "edge"), "last cuts": ("walls", "edge"), "face": ("face",),
         "curves": ("surface", "bulk", "fillet"), "edges": ("chamfer", "bevel", "broken"), "engraving": ("engrave", "text", "vee"), "countersinks": ("sink",), "everything": ()}
COARSE = {2: 0.4, 2.5: 0.45, 3: 0.5, 4: 0.7, 5: 0.8, 6: 1, 8: 1.25, 10: 1.5, 12: 1.75, 14: 2, 16: 2, 20: 2.5}
SIDES = {"+Z": "top", "-Z": "bottom", "-Y": "front", "+Y": "back", "-X": "left", "+X": "right"}
METHODS = {"machine_tap": "tapped", "thread_mill": "thread milled", "hand_tap": "tapped by hand"}

DECLARATION = {
    "name": "change_plan",
    "description": (
        "Change HOW the loaded part is cut, not the part itself: which tool makes a cut, a cut left out, threads or fits for plain holes it has, spotting, one end mill for all holes, clamps or vise, "
        "from which sides, how many at once. Only for a part whose list of cuts is shown below ('How it is cut now'). Give only what changes; several things go into one call. "
        "The page then makes the program again from the same part and says what comes of it. Sizes and shapes are changed with model_part instead."
    ),
    "parameters": {
        "type": "OBJECT",
        "properties": {
            "cuts": {"type": "ARRAY", "description": "Changes for some of the cuts", "items": {"type": "OBJECT", "properties": {
                "cut": {"type": "STRING", "description": f"A cut's name as the list has it, such as 'drill 0.266', or all of a kind: {', '.join(KINDS)}. 'last cuts' are the finishing passes along walls and round the outside"},
                "tool": {"type": "STRING", "description": "The tool for it: T5, one of those the list names for that cut, or its size: '1/4', '6 mm'"},
                "leave_out": {"type": "BOOLEAN", "description": "true: it is not cut; false: it is cut again"}}, "required": ["cut"]}},
            "holes": {"type": "ARRAY", "description": "What plain holes the part has already become, all of one size at once", "items": {"type": "OBJECT", "properties": {
                "size": {"type": "NUMBER", "description": "The holes' size as the list has it, in the part's unit"},
                "make": {"type": "STRING", "description": "A thread such as 1/4-20 or M6x1, 'reamed', or 'plain'"},
                "how": {"type": "STRING", "description": "For a thread: machine_tap, thread_mill or hand_tap. Leave it out when it was not said"}}, "required": ["size", "make"]}},
            "way": {"type": "STRING", "description": "The whole program planned with one wish: least_time, drills (a drill for each size of hole), mill (one end mill for all plain holes), few (the fewest tool changes) or quick (the quickest cutting)"},
            "spot": {"type": "BOOLEAN", "description": "Are holes spotted before they are drilled"},
            "finish": {"type": "STRING", "description": "Curved faces: smooth, normal or quick"},
            "break_edges": {"type": "NUMBER", "description": "How wide sharp edges are broken, in the part's unit; 0: left sharp"},
            "hold": {"type": "STRING", "description": "clamps or vise"},
            "sides": {"type": "ARRAY", "items": {"type": "STRING"}, "description": "The only sides it is cut from: top, bottom, front, back, left, right; or all"},
            "count": {"type": "INTEGER", "description": "So many of the part at once; 1: one"},
            "count_held": {"type": "STRING", "description": "Several at once: plate (out of one plate, the usual) or vises (one in each vise, each with its own zero)"},
            "tools": {"type": "ARRAY", "items": {"type": "INTEGER"}, "description": "Tool numbers to be used wherever they fit; an empty list: no wish any more"},
            "only_these_tools": {"type": "BOOLEAN", "description": "With tools: nothing but these"},
        },
    },
}


# ------------------------------------------------------------------ what there is
def now(sidecar: Any, tools: list[dict]) -> dict | None:
    """What can be changed about the loaded program, out of what is kept with it; None: it has no list of cuts."""
    raw = sidecar if isinstance(sidecar, dict) else {}
    made = raw.get("part_cuts") if isinstance(raw.get("part_cuts"), dict) else {}
    cuts = [c for c in made.get("cuts") or [] if isinstance(c, dict) and c.get("key") and c.get("title")]
    if not cuts or not str(raw.get("part_script") or "").strip():
        return None
    whole = made.get("whole") if isinstance(made.get("whole"), dict) else {}
    return {"name": str(raw.get("name") or ""), "mm": raw.get("units") == "mm", "cuts": cuts, "holes": [h for h in made.get("holes") or [] if isinstance(h, dict) and h.get("d")], "script": str(raw["part_script"]),
            "cam": raw.get("part_cam") if isinstance(raw.get("part_cam"), dict) else {}, "holdings": [h for h in whole.get("holdings") or [] if isinstance(h, dict) and h.get("face")],
            "tools": {int(t["tool"]): t for t in tools or [] if str(t.get("tool", "")).isdigit()}}


def _name(at: dict, n: Any) -> str:
    t = at["tools"].get(int(n or 0)) or {}
    words = re.sub(r"^\[[^\]]*\]\s*", "", str(t.get("comment") or "").split(", sim tool")[0]).strip()
    return f"T{n}" + (f" {words[:32]}" if words and not words.startswith("sim tool") else "")


def _size(at: dict, h: dict) -> str:
    return f"{float(h['d']) * (25.4 if at['mm'] else 1):.{3 if at['mm'] else 4}f}".rstrip("0").rstrip(".")


def _clamped(at: dict) -> bool:
    return bool(re.search(r"^clamp\(", at["script"], re.M))


def words(at: dict | None) -> str:
    """The same for the assistant, after the part's Python."""
    if not at:
        return ""
    rows = []
    for c in at["cuts"][:50]:
        others = [int(n) for n in c.get("choices") or [] if n != c.get("tool")][:10]
        rows.append(f"- {c['key']}: {c.get('n', 1)} x {c['title']}" + (f", holding {c['holding']}" if c.get("holding") else "")
                    + (", left out" if c.get("skip") else f", {_name(at, c['tool'])}" if c.get("tool") else "") + (f"; could be {', '.join(f'T{n}' for n in others)}" if others else ""))
    cam = at["cam"]
    many = cam.get("copies") if isinstance(cam.get("copies"), dict) else {}
    held = "; ".join(f"{h.get('n')}. {h.get('words') or SIDES.get(h['face'], '')}, {str((h.get('how') or {}).get('kind') or '')}" for h in at["holdings"])
    facts = [f"Held: {held}" if held else f"Held once, {'in clamps' if _clamped(at) else 'in the vise or as the operator likes'}", f"Made {many.get('count', 1)} at a time", f"Way: {next((w for i, w in WAYS.values() if i == str(cam.get('way') or '')), '')}",
             "Holes: " + (", ".join(f"{h.get('n', 1)} x {_size(at, h)}" + (f" with thread {h['thread']}" if h.get("thread") else " reamed" if h.get("ream") else "") for h in at["holes"][:20]) or "none")]
    return "\nHow it is cut now (change_plan changes this and leaves the part as it is; sizes in " + ("mm" if at["mm"] else "inches") + "):\n" + "\n".join(rows + [f"{f}." for f in facts])


# ------------------------------------------------------------------ what is asked for
class No(Exception):
    """It can't be done: why, in plain words"""


def _low(c: dict) -> str:
    t = str(c["title"]).lower()
    return re.sub(r"\bnpt\b", "NPT", t)


def _some(rows: list[str], most: int = 4) -> str:
    return ", ".join(rows[:most]) + (f" and {len(rows) - most} more" if len(rows) > most else "")


def _which(at: dict, said: str) -> tuple[list[dict], bool]:
    """(the cuts that are meant, was it one of them by its name)"""
    want = re.sub(r"\s+", " ", str(said or "").strip().lower())
    one = [c for c in at["cuts"] if c["key"].lower() == want] or [c for c in at["cuts"] if str(c["title"]).lower() == want]
    if one:
        return one, True
    kind = {"all": "everything", "hole": "holes", "drills": "holes", "pocket": "pockets", "slot": "slots", "windows": "pockets", "outline": "outside", "walls": "last cuts", "finishing": "last cuts", "last cut": "last cuts", "curved faces": "curves",
            "chamfers": "edges", "text": "engraving", "top": "face", "facing": "face"}.get(want, want)
    if kind not in KINDS:
        raise No(f"There is no cut called {want or 'that'}. There are: {_some([c['key'] for c in at['cuts']], 12)}")
    found = [c for c in at["cuts"] if (not KINDS[kind] or c.get("kind") in KINDS[kind]) and c.get("kind") != "spot" and (kind != "slots" or "SLOT" in c["title"])]
    if not found:
        raise No(f"There is nothing of that kind here: {kind}")
    return found, False


def _length(text: str) -> tuple[float, bool] | None:
    """(inches, was it said in mm) of '1/4', '1 1/4', '.25', '6 mm'"""
    m = re.search(r"(?:(\d+)[ -])?(\d+)/(\d+)|(\d*\.\d+|\d+)", text)
    if not m:
        return None
    v = int(m[1] or 0) + int(m[2]) / int(m[3]) if m[2] and int(m[3]) else float(m[4] or 0)
    mm = bool(re.match(r"\s*(?:mm|millim)", text[m.end():]))
    return (v / 25.4 if mm else v, mm) if v > 0 else None


def _tool(at: dict, said: Any, cuts: list[dict]) -> int:
    """The number of the tool that is meant, by its number or its size: of several of a size the one that most of these cuts can be made with"""
    text = str(said).strip().lower()
    can = lambda n: sum(n == c.get("tool") or n in (c.get("choices") or []) for c in cuts)  # noqa: E731
    m = re.fullmatch(r"t?\s*(\d{1,3})(?:\.0)?", text)
    if m and int(m[1]) in at["tools"]:
        return int(m[1])
    if text.startswith("t") and m:
        raise No(f"There is no T{m[1]} in this shop")
    size = _length(text)
    if not size:
        raise No(f"Which tool is {text[:40] or 'that'}? Say its number, such as T5, or its size")
    near = [n for n, t in at["tools"].items() if abs(float(t.get("diameter") or 0) - size[0]) < 0.0006]
    asks = re.search(r"ball|drill|end ?mill|tap|ream", text)
    if asks:
        wants = asks[0].replace(" ", "")
        near = [n for n in near if wants in str(at["tools"][n].get("comment") or "").lower().replace(" ", "")] or ([] if wants != "endmill" else [n for n in near if can(n)])
    if not near:
        raise No(f"There is no {text[:40]} in this shop")
    return sorted(near, key=lambda n: (-can(n), n))[0]


def _thread(name: str) -> tuple[str, float, float]:
    """(a thread as the part's Python has it, its outside diameter and its pitch in inches)"""
    s = re.sub(r"\s+", " ", name.strip().upper().replace("×", "X"))
    m = re.fullmatch(r"M(\d+(?:\.\d+)?)(?: ?X ?(\d+(?:\.\d+)?))?", s)
    if m:
        pitch = float(m[2]) if m[2] else COARSE.get(float(m[1]))
        if not pitch or pitch >= float(m[1]):
            raise No(f"Which pitch has {name}? Say it as M8x1.25")
        return f"M{float(m[1]):g}x{pitch:g}", float(m[1]) / 25.4, pitch / 25.4
    m = re.fullmatch(r"(?:(#)?(\d+)|(\d+)/(\d+))-(\d+)(?: ?UN[CF]?)?", s)
    if not m or (m[3] and not int(m[4])) or not int(m[5]):
        raise No(f"{name.strip()[:30]} is no thread that is known here. Say it as 1/4-20 or M6x1")
    if m[3]:
        return f"{m[3]}/{m[4]}-{m[5]}", int(m[3]) / int(m[4]), 1 / int(m[5])
    small = bool(m[1]) or int(m[2]) in (0, 2, 3, 4, 5, 6, 8, 10, 12) and int(m[5]) >= 24
    return (f"#{m[2]}-{m[5]}", 0.06 + 0.013 * int(m[2]), 1 / int(m[5])) if small else (f"{m[2]}-{m[5]}", float(m[2]), 1 / int(m[5]))


def _holes(at: dict, q: dict) -> tuple[list[str], str]:
    k = 25.4 if at["mm"] else 1
    try:
        size = float(q.get("size"))
    except (TypeError, ValueError):
        raise No("Which holes? Say their size") from None
    h = next((h for h in at["holes"] if abs(float(h["d"]) * k - size) < (0.03 if at["mm"] else 0.0015)), None)
    if not h:
        raise No(f"There is no hole of {size:g} here. There are: {_some([_size(at, x) for x in at['holes']], 12) or 'none'}")
    written = next((m[1] for m in re.finditer(r"^(?:thread_holes\(\"[^\"\n]*\", |ream_holes\()([\d.]+)", at["script"], re.M) if abs(float(m[1]) - float(h["d"]) * k) < 6e-4 * k), "")
    make, n = str(q.get("make") or "").strip(), int(h.get("n") or 1)
    if (h.get("thread") or h.get("ream")) and not written:
        raise No(f"The {_size(at, h)} hole has its {'thread' if h.get('thread') else 'fit'} from the part's Python: change it there, with model_part")
    size_s = written or _size(at, h)
    what = f"{'the hole' if n == 1 else f'the {n} holes'} of {_size(at, h)}"
    if make.lower() in ("plain", "none", ""):
        return [size_s, ""], f"{what} plain"
    if re.match(r"ream", make, re.I):
        return [size_s, "ream"], f"{what} reamed"
    name, wide, pitch = _thread(make)
    # (from its smallest core to a loose tap drill: threadsFor() in planner/read-program/part_cuts.js)
    if not wide - 1.0825 * pitch - 0.0015 < float(h["d"]) < wide - pitch + max(0.003, 0.02 * (wide - pitch)):
        raise No(f"A hole of {_size(at, h)} is no size for {name}")
    how = str(q.get("how") or "").strip()
    if how and how not in METHODS:
        raise No("A thread is made with machine_tap, thread_mill or hand_tap")
    return [size_s, name + (f"|{how}" if how else "")], f"{what} with thread {name}" + (f", {METHODS[how]}" if how else "")


def _sides(at: dict, said: list) -> tuple[dict, str]:
    want = [str(s).strip().lower() for s in said]
    held, was = at["holdings"], at["cam"].get("hold") if isinstance(at["cam"].get("hold"), dict) else {}
    if want == ["all"]:
        if not was:
            raise No("It is cut from every side that it needs already")
        return {"way": was["way"] if str(was.get("way") or "one") != "one" else "own"}, "from all sides that it needs"
    if any(s not in SIDES.values() for s in want) or not want:
        raise No("Its sides are top, bottom, front, back, left and right")
    if len(held) < 2:
        raise No("It is cut from one side only as it is")
    names = {SIDES.get(h["face"], ""): h["face"] for h in held}
    never = [s for s in want if s not in names]
    if never:
        raise No(f"Nothing is cut with its {never[0]} up. It is held with these up: {', '.join(names)}")
    first = SIDES.get(held[0]["face"], "")
    if first not in want:
        raise No(f"It begins with its {first} up, and the rest counts on that. The other sides can be left out, this one can't")
    if len(want) == 1:
        return {"way": "one"}, f"only from the {first}"
    out = sorted({f for s, f in names.items() if s not in want} | set(was.get("without") or []) - {names[s] for s in want})
    if not out:
        raise No("It is cut from these sides already")
    return {**({"way": was["way"]} if was.get("way") else {}), "without": out}, f"only from the {' and the '.join(want)}"


def hold(a: dict, at: dict | None) -> tuple[dict | None, str]:
    """(what the page is to change, "") or (None, why it can't be)"""
    if not at:
        return None, "The loaded program has no list of cuts that could be changed. Make the part first, or change its Python with model_part"
    try:
        return _hold(a if isinstance(a, dict) else {}, at), ""
    except No as exc:
        return None, str(exc)
    except (TypeError, ValueError, KeyError, AttributeError):
        return None, "That was not understood: cuts and holes are lists of objects, sides and tools are lists"


def _hold(a: dict, at: dict) -> dict:
    plan: dict[str, Any] = {"over": {}, "holes": [], "cam": {}, "free": []}
    said: list[str] = []
    for q in a.get("cuts") or []:
        cuts, single = _which(at, q.get("cut"))
        name = _low(cuts[0]) if single and len(cuts) == 1 else str(q["cut"]).lower()
        if q.get("leave_out") is not None:
            off, can = bool(q["leave_out"]), [c for c in cuts if not c.get("must")]
            if not can:
                raise No(f"{name[:1].upper() + name[1:]} can't be left out by itself: say what its hole should be instead, such as plain")
            for c in can:
                plan["over"][c["key"]] = {"skip": off}
            said.append(f"{name} {'left out' if off else 'cut again'}")
        if str(q.get("tool") or "").strip():
            n = _tool(at, q["tool"], cuts)
            can = [c for c in cuts if n == c.get("tool") or n in (c.get("choices") or [])]
            if not can:
                fits = sorted({x for c in cuts for x in c.get("choices") or [] if x in at["tools"]})
                raise No(f"{_name(at, n)} can't make {'it' if single else 'any of them'}: {_some([_low(c) for c in cuts], 3)}. {'What can: ' + _some([_name(at, x) for x in fits], 6) if fits else 'No other tool here can'}")
            for c in can:
                if n != c.get("tool") or c.get("skip"):
                    plan["over"][c["key"]] = {**plan["over"].get(c["key"], {}), "tool": n}
            if not any(c["key"] in plan["over"] for c in can):
                raise No(f"{_name(at, n)} makes {name} already")
            stay = [c for c in cuts if c not in can and c.get("kind") not in ("tap", "ream", "thread", "npt")]
            said.append(f"{name} with {_name(at, n)}" + (f". It does not fit {_some([_low(c) for c in stay], 3)}, which stays as it is" if stay else ""))
    if at["cuts"] and all(plan["over"].get(c["key"], c).get("skip") for c in at["cuts"] if c.get("kind") != "spot"):
        raise No("Then nothing would be cut at all")
    for q in a.get("holes") or []:
        row, text = _holes(at, q)
        plan["holes"].append(row)
        said.append(text)
    if a.get("way"):
        key = str(a["way"]).strip().lower()
        if key not in WAYS:
            raise No(f"The ways are {', '.join(WAYS)}")
        plain = [c["key"] for c in at["cuts"] if c.get("plain")]
        if key in ("drills", "mill") and not plain:
            raise No("There are no plain holes right through here, for which a drill or an end mill could be chosen")
        plan["cam"]["way"], plan["free"] = WAYS[key][0], plain
        said.append(WAYS[key][1])
    if isinstance(a.get("spot"), bool):
        spots = any(c.get("kind") == "spot" for c in at["cuts"])
        if not a["spot"] and not spots:
            raise No("Nothing is spotted here as it is")
        if a["spot"] and spots:
            raise No("What is drilled is spotted already")
        if a["spot"] and at["cam"].get("spot") is not False:
            raise No("No hole here gets a spot: there is no spot drill in this shop, or nothing is drilled")
        plan["cam"]["spot"] = a["spot"]
        said.append("a spot before each drill" if a["spot"] else "no spotting")
    if a.get("finish"):
        if a["finish"] not in ("smooth", "normal", "quick"):
            raise No("Curved faces are smooth, normal or quick")
        if not any(c.get("kind") == "surface" for c in at["cuts"]):
            raise No("There are no curved faces here")
        plan["finish"] = a["finish"]
        said.append(f"curved faces {a['finish']}")
    if a.get("break_edges") is not None:
        wide = float(a["break_edges"])
        if not 0 <= wide <= (3.175 if at["mm"] else 0.125):
            raise No("That is more than breaking an edge: a chamfer is drawn, with model_part")
        plan["broken"] = f"{wide:g}" if wide else ""
        said.append(f"sharp edges broken {wide:g}" if wide else "edges left sharp")
    if a.get("hold"):
        how = str(a["hold"]).strip().lower().rstrip("s")
        if how not in ("clamp", "vise"):
            raise No("It is held in clamps or in the vise")
        if (how == "clamp") == _clamped(at):
            raise No("It is held in clamps already" if how == "clamp" else "No clamps are used here: it is held in the vise, or as the list says")
        plan["clamps"] = how == "clamp"
        said.append("held in clamps" if plan["clamps"] else "held in the vise")
    if a.get("sides"):
        plan["hold"], text = _sides(at, [a["sides"]] if isinstance(a["sides"], str) else list(a["sides"]))
        said.append(text)
    if a.get("count") is not None:
        n, many = int(a["count"]), at["cam"].get("copies") if isinstance(at["cam"].get("copies"), dict) else {}
        way = "zeros" if str(a.get("count_held") or "").lower().startswith("vise") else "plate"
        if not 1 <= n <= 100:
            raise No("From 1 to 100 at a time")
        if n == int(many.get("count") or 1) and (n == 1 or (many.get("way") == "vises") == (way == "zeros")):
            raise No("It is made one at a time as it is" if n == 1 else f"{n} are made at a time as it is")
        plan["count"] = [n, way]
        said.append("one at a time" if n == 1 else f"{n} {'in vises' if way == 'zeros' else 'out of one plate'}")
    if a.get("tools") is not None:
        list_ = [int(n) for n in a["tools"]]
        lacks = [n for n in list_ if n not in at["tools"]]
        if lacks:
            raise No(f"There is no T{lacks[0]} in this shop")
        plan["job"] = {"first": list_[:20], "only": a.get("only_these_tools") is True} if list_ else None
        said.append(f"{'nothing but' if list_ and plan['job']['only'] else 'if they fit,'} {_some([_name(at, n) for n in list_], 5)}" if list_ else "no tools named for this job")
    if not said:
        raise No("Nothing of it is a change of how it is cut. That can be: a cut's tool, a cut left out, a thread or fit for a hole, spotting, one end mill for the holes, clamps or vise, which sides, how many")
    text = "; ".join(said)
    return {**plan, "id": f"{next(_ids)}-{time.time_ns()}", "name": at["name"], "words": text[:1].upper() + text[1:], "at": time.monotonic()}


def fresh(p: dict | None) -> dict | None:
    return p if p and time.monotonic() - p["at"] < HELD_S else None


def change(a: dict, proxy: Any) -> dict:
    """the tool call: {"ok", "message"}; the page fetches proxy.plan"""
    plan, wrong = hold(a, (proxy.get_context() or {}).get("plan"))
    if plan is None:
        return {"ok": False, "message": wrong}
    proxy.plan = plan
    return {"ok": True, "message": f"Changing how {plan['name']} is cut. {plan['words']}. The page makes the program again now and says there what comes of it"}


# ------------------------------------------------------------------ without an AI
_COUNT = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10, "twelve": 12}
_THEM = r"(?:all(?: of)?(?: them| the holes| holes)?|them(?: all)?|(?:all )?the holes|every hole|everything)"
_KIND = {"pocket": "pockets", "pockets": "pockets", "slot": "slots", "slots": "slots", "hole": "holes", "holes": "holes", "outside": "outside", "outline": "outside", "walls": "last cuts", "curves": "curves", "curved faces": "curves", "chamfers": "edges", "chamfer": "edges",
         "engraving": "engraving", "text": "engraving", "countersinks": "countersinks", "facing": "face", "everything": "everything", "last cut": "last cuts", "last cuts": "last cuts", "finishing pass": "last cuts", "finishing passes": "last cuts", "finish pass": "last cuts"}
_WHAT = "|".join(sorted(_KIND, key=len, reverse=True))
_TOOL = r"(?:the |a |an |my )?(t ?\d{1,3}|(?:\d+[ -])?\d+/\d+|\d*\.\d+|\d+ ?mm)(?: ?(?:inch|in|\"))?( ball end ?mill| end ?mill| drill)?(?: cutter| tool| mill)?"
_SIDE = "|".join(SIDES.values())


def simple(text: str) -> list[tuple[str, dict]] | None:
    """One of the commonest sentences as a call of change_plan; None: it is something else. Only a sentence that says nothing besides is read."""
    low = re.sub(r"\s+", " ", re.sub(r"[.!?]+(?:\s|$)|,", " ", str(text or "").lower().replace("’", "'"))).strip()
    low = re.sub(r"^(?:please |now |can you |could you |just )+|(?: please| instead| now)+$", "", low)
    is_ = lambda pattern: re.fullmatch(pattern, low)  # noqa: E731
    yes = lambda **args: [("change_plan", args)]  # noqa: E731
    if is_(r"(?:no|without|skip(?: the)?|leave out the|don't do any) (?:spots?|spotting|spot drill(?:ing)?)|(?:don't|do not) spot(?: it| them| the holes| anything)?"):
        return yes(spot=False)
    if is_(r"(?:spot (?:the holes|them|it)|with spots?|with spotting)(?: again| first)?"):
        return yes(spot=True)
    if is_(r"(?:(?:hold|clamp|put|keep) (?:it|the part) )?(?:in|with|by|down with) (?:the )?clamps|(?:use|with) clamps|clamp it(?: down)?(?: on the table)?|no vise"):
        return yes(hold="clamps")
    if is_(r"(?:(?:hold|clamp|put|keep) (?:it|the part) )?in (?:the|a|my) vise|use (?:the|a|my) vise|(?:no|without) clamps"):
        return yes(hold="vise")
    m = is_(rf"(?:(?:cut|make|mill|do) (?:it )?)?(?:only|just) (?:from )?(?:the |its )?({_SIDE})(?: side)?|(?:(?:cut|make|mill|do) (?:it )?)?from (?:the |its )?({_SIDE})(?: side)? only")
    if m:
        return yes(sides=[m[1] or m[2]])
    if is_(r"(?:(?:cut|make|mill) it )?from all(?: its)?(?: the)? sides"):
        return yes(sides=["all"])
    m = is_(rf"(?:(?:make|cut|i want|i need|give me) )?({'|'.join(_COUNT)}|\d{{1,3}})(?: (?:of (?:them|these|those|it)|parts|pieces|at (?:a time|once)|copies))+(?: in one go)?( (?:out of|from) one plate| in (?:the )?vises)?")
    if m:
        return yes(count=_COUNT.get(m[1]) or int(m[1]), **({"count_held": "vises"} if (m[2] or "").endswith("vises") else {}))
    if is_(rf"(?:drill|make|cut|mill|bore|do) {_THEM} with (?:only )?(?:one|a single|the same|1) (?:end ?mill|cutter|tool)|one end ?mill for (?:all(?: of)? )?(?:the |them|)(?:holes)?(?: all)?"):
        return yes(way="mill")
    if is_(r"(?:use |with )?(?:a|one) drill for (?:each|every)(?: size)?(?: of)?(?: holes?)?"):
        return yes(way="drills")
    if is_(r"(?:(?:use|with|make it with) )?(?:the )?(?:fewest|least|fewer|as few) tool changes(?: as possible)?"):
        return yes(way="few")
    m = is_(rf"(?:use|take) {_TOOL} (?:for|on|in) (?:all )?(?:of )?(?:the )?({_WHAT})") or None
    if m:
        return yes(cuts=[{"cut": _KIND[m[3]], "tool": (m[1] + (m[2] or "")).strip()}])
    m = is_(rf"(?:cut|mill|clear|make|drill|bore|do) (?:all )?(?:of )?(?:the )?({_WHAT}) (?:with|using) {_TOOL}")
    if m:
        return yes(cuts=[{"cut": _KIND[m[1]], "tool": (m[2] + (m[3] or "")).strip()}])
    m = is_(rf"(?:leave out|skip|don't cut|do not cut|don't make|no|without) (?:all )?(?:the |any |a )?({_WHAT})|leave (?:the )?({_WHAT}) out")
    if m and (m[1] or m[2]) != "everything":
        return yes(cuts=[{"cut": _KIND[m[1] or m[2]], "leave_out": True}])
    m = is_(rf"cut (?:the )?({_WHAT}) again")
    if m:
        return yes(cuts=[{"cut": _KIND[m[1]], "leave_out": False}])
    m = is_(r"(tap|thread|ream) (?:all )?(?:the )?(\d*\.\d+|\d+(?:\.\d+)? ?mm) holes?(?: (?:to|for|with|as)?(?: an?)? ?((?:#?\d+(?:/\d+)?-\d+)|m\d+(?:\.\d+)?(?: ?x ?[\d.]+)?))?")
    if m and (m[1] == "ream") != bool(m[3]):
        return yes(holes=[{"size": float(m[2].replace("mm", "")), "make": "reamed" if m[1] == "ream" else m[3].upper().replace(" ", ""), **({"how": "machine_tap"} if m[1] == "tap" else {})}])
    return None
