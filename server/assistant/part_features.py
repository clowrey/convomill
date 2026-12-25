"""part_features.py - a part as an exact list of features, and from that one list both its model and its program.

The assistant describes a part with these (FORMAT is what it is told). Nothing is filled in here: a position,
size or depth that is missing, a word that is not known, or a feature no tool in the table can cut is
refused with the reason, so that the assistant puts it right. A guessed default would end up in the
model as well as in the program, and the two would agree on a wrong part.

    read(norm)            the features, checked, in the part's units, from the block's left front top corner
    plan(norm, feats, tools)   (tool, blocks) operations, each with a tool that fits
    script(norm, feats)   the same features as build123d code
    edges(norm, feats)    the same as lines, for a preview without build123d
"""
from __future__ import annotations

import math
import re
import sys
from pathlib import Path
from typing import Any

FORMAT = """part_spec: {"name", "units": "inch"|"mm", "material": as named or its grade ("6061", "1018", "304", "4140 PH", "O1", "cast iron", "bronze", "copper", "titanium", "delrin", "acrylic", "oak", "G10"), "origin": "corner"|"center" (where program zero is, on the block's top), "stock": {"x", "y", "z"}, "features": [...]}
Every position in a feature is [x, y] from the block's LEFT FRONT corner (x to the right, y to the back), also when origin is "center".
Every depth is positive and counts from the TOP OF THE BLOCK as it is clamped (add what a face cut or a step above it takes off), or is "through". All numbers in "units". Give sizes of the finished part: tools, offsets, passes and break-through are worked out.
{"type":"hole","at":[[x,y],...],"dia","depth","cbore":{"dia","depth"}?,"csink":{"dia","angle"}?}   csink dia: at the finished surface the hole is in; any round hole or round pocket, drilled or milled as its size needs
{"type":"bolt_circle","center":[x,y],"circle_dia","count","start_angle","dia","depth","cbore"?,"csink"?}   all of center, count and start_angle; start_angle in degrees counterclockwise from +x (12 o'clock = 90)
{"type":"pocket","center":[x,y],"size":[along x, along y],"r"?,"depth","angle"?}   r: corner radius, only when one is asked for; a side on the edge of the block is open
{"type":"slot","from":[x,y],"to":[x,y],"width","depth"}   round ends; from and to are the CENTRES of the end radii (overall length = distance + width)
{"type":"ring","center":[x,y],"outer":dia,"inner":dia,"depth"}   round groove
{"type":"step","sides":["left"|"right"|"front"|"back",...],"width","depth"}   an edge cut lower
{"type":"outside","center":[x,y],"dia" or "size":[x,y],"r"?,"depth"}   everything around this outline cut away to that depth: a raised boss or pad (one, or a smaller one on a larger one; two beside each other can't be said this way)
{"type":"face","depth"}   the whole top taken down
{"type":"engrave","text","at":[x,y],"height"?,"depth"?,"angle"?,"align"?}   a part number, serial number, date or label in letters of single lines. at: the middle of the text, or with "align":"left"|"right" the middle of that end; height of a capital (0.125 inch or 3 mm when nobody says); depth: this one counts from the SURFACE THE TEXT IS ON (0.005 inch or 0.13 mm when nobody says); angle counterclockwise. All of it on one flat surface, clear of holes and edges: when nobody says where, take such a place and say which
Each may have "tool" ("T5") when the operator names one; otherwise leave it out and one that fits is chosen."""

SIDES = ("left", "right", "front", "back")
# the letters: planner/python/stick_font.py of the web console, which the page's own Python uses too

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import folders  # noqa: E402

folders.import_all()
_STATIC = str(folders.REPO / "planner/python")
_ALIAS = {
    "at": ("at", "positions", "points", "centers", "locations"),
    "dia": ("dia", "diameter", "hole_diameter", "hole_dia"),
    "center": ("center", "centre"),
    "size": ("size",),
    "r": ("r", "corner_radius"),
    "depth": ("depth",),
    "angle": ("angle", "rotation"),
    "cbore": ("cbore", "counterbore"),
    "csink": ("csink", "countersink"),
    "circle_dia": ("circle_dia", "bcd", "bolt_circle_diameter"),
    "count": ("count", "holes"),
    "start_angle": ("start_angle", "a"),
    "from": ("from",), "to": ("to",), "width": ("width",), "outer": ("outer",), "inner": ("inner",), "sides": ("sides", "side"),
    "text": ("text", "string"), "height": ("height", "letter_height", "text_height"), "align": ("align",),
}
_NEEDS = {
    "hole": (("at", "dia", "depth"), ("cbore", "csink")),
    "bolt_circle": (("center", "circle_dia", "count", "start_angle", "dia", "depth"), ("cbore", "csink")),
    "pocket": (("center", "size", "depth"), ("r", "angle")),
    "slot": (("from", "to", "width", "depth"), ()),
    "ring": (("center", "outer", "inner", "depth"), ()),
    "step": (("sides", "width", "depth"), ()),
    "outside": (("center", "depth"), ("size", "dia", "r")),
    "face": (("depth",), ("dia", "center")),
    "engrave": (("text", "at"), ("height", "depth", "angle", "align")),
}
_OPTIONS = {"tool": "tool", "stepdown": "stepdown", "k": "stepdown", "feed": "feed", "f": "feed", "plunge_feed": "plunge", "p": "plunge",
            "peck": "peck", "finish_allow": "finish", "l": "finish", "walls_only": "walls_only"}
_IGNORED = {"type", "name", "note", "notes", "comment", "label", "id", "description"}
_TYPES = {"bore": "hole", "circle_pocket": "hole", "round_pocket": "hole", "corner_holes": "corner_holes", "frame_pocket": "pocket",
          "rectangle_pocket": "pocket", "face_mill": "face", "face_circle": "face", "circular_face": "face", "boss": "outside", "pad": "outside", "groove": "ring",
          "engraving": "engrave", "text": "engrave", "engrave_text": "engrave"}


def _num(v: Any) -> float | None:
    if isinstance(v, bool) or v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def _point(v: Any) -> tuple[float, float] | None:
    if isinstance(v, dict):
        v = [v.get("x"), v.get("y")]
    if not isinstance(v, (list, tuple)) or len(v) != 2:
        return None
    x, y = _num(v[0]), _num(v[1])
    return None if x is None or y is None else (x, y)


def _old_words(f: dict, kind: str, ox: float, oy: float, X: float, Y: float) -> dict:
    """The words of earlier part descriptions (cx, cy, x1, height, ... counted from program zero) as the ones above."""
    f = dict(f)

    def pt(a: str, b: str) -> list | None:
        if a in f or b in f:
            x, y = _num(f.pop(a, None)), _num(f.pop(b, None))
            return None if x is None or y is None else [x + ox, y + oy]
        return None
    if kind in ("hole", "pocket", "bolt_circle", "ring", "outside", "face") and not any(k in f for k in ("center", "centre", "at")):
        p = pt("cx", "cy") or pt("x", "y")
        if p is not None:
            f["center"] = p
    if kind == "hole":
        c = f.pop("center", f.pop("centre", None))
        if c is not None and not any(k in f for k in _ALIAS["at"]):
            f["at"] = [c]
        elif c is None and str(f.get("type")).lower() in ("bore", "circle_pocket") and not any(k in f for k in _ALIAS["at"]):
            f["at"] = [[X / 2, Y / 2]]
        if "radius" in f and not any(k in f for k in _ALIAS["dia"]):
            f["dia"] = 2 * (_num(f.pop("radius")) or 0)
    if kind == "pocket" and "size" not in f and "width" in f and "height" in f:
        f["size"] = [f.pop("width"), f.pop("height")]
    if kind == "pocket" and str(f.get("type")).lower() != "pocket" and "center" not in f and "centre" not in f:
        f["center"] = [X / 2, Y / 2]
    if kind == "bolt_circle":
        if "radius" in f and "circle_dia" not in f:
            f["circle_dia"] = 2 * (_num(f.pop("radius")) or 0)
        elif "diameter" in f and "hole_diameter" in f:
            f["circle_dia"] = f.pop("diameter")
    if kind == "slot" and "from" not in f and "x1" in f:
        a, b = pt("x1", "y1"), pt("x2", "y2")
        f.update({k: v for k, v in (("from", a), ("to", b)) if v is not None})
    if kind == "face":
        round_one = str(f.pop("shape", "")).lower() in ("circle", "round", "cylinder", "disc", "disk") or str(f.get("type")).lower() in ("face_circle", "circular_face")
        if "radius" in f:
            f["dia"] = 2 * (_num(f.pop("radius")) or 0)
        elif round_one and not any(k in f for k in _ALIAS["dia"]):
            f["dia"] = min(X, Y)
    if kind == "outside" and "radius" in f:
        f["dia"] = 2 * (_num(f.pop("radius")) or 0)
    return f


def read(norm: dict, tools: list[dict] | None = None) -> list[dict]:
    """The features of a normalized part, checked. Raises ValueError with everything that is wrong."""
    X, Y, Z = (float(norm["stock"][k]) for k in "xyz")
    ox, oy = (X / 2, Y / 2) if norm["origin"] == "center" else (0.0, 0.0)
    eps = 0.05 if norm["units"] == "mm" else 0.002
    out: list[dict] = []
    wrong: list[str] = []
    for i, raw in enumerate(norm["features"], 1):
        name = str(raw.get("type", "")).strip().lower()
        kind = _TYPES.get(name, name)
        errs: list[str] = []
        if kind == "corner_holes":
            one = _num(raw.get("inset", raw.get("offset")))
            ix, iy = _num(raw.get("inset_x", one)), _num(raw.get("inset_y", one))
            raw = {k: v for k, v in raw.items() if k not in ("inset", "offset", "inset_x", "inset_y")}
            if ix is None or iy is None:
                wrong.append(f"feature {i} (corner_holes): inset is missing")
                continue
            raw["at"] = [[ix, iy], [X - ix, iy], [X - ix, Y - iy], [ix, Y - iy]]
            kind = "hole"
        if kind not in _NEEDS:
            hint = {"cavity": ": a bowl needs a ball end mill and a program of its own (write_dp_program)", "circle_profile": ": use outside for a boss, ring for a groove, hole for a round pocket", "frame_profile": ": use outside for a pad, pocket for an opening"}.get(name, "")
            wrong.append(f"feature {i}: type '{name}' is not one of {', '.join(_NEEDS)}{hint}")
            continue
        raw = _old_words(raw, kind, ox, oy, X, Y)
        need, may = _NEEDS[kind]
        f: dict[str, Any] = {"type": kind}
        used = set(_IGNORED)
        for key in (*need, *may):
            for alias in _ALIAS.get(key, (key,)):
                if alias in raw and raw[alias] is not None:
                    f[key] = raw[alias]
                    used.add(alias)
                    break
            used.update(a for a in _ALIAS.get(key, (key,)) if a in raw and raw[a] is None)
        for k, v in raw.items():
            if k in _OPTIONS and k not in used:
                if v is not None:
                    f[_OPTIONS[k]] = v
                used.add(k)
        if kind == "bolt_circle" and "dia" not in f:
            t = next((t for t in shop_tools(tools, norm["units"]) if t["tool"] == _tool_number(f.get("tool"))), None)
            if t:
                f["dia"] = t["dia"]                      # "drill them with T1"
        extra = [k for k in raw if k not in used]
        if extra:
            errs.append(f"does not know {', '.join(repr(k) for k in extra)} (it takes {', '.join((*need, *may, 'tool'))})")
        missing = [k for k in need if k not in f]
        if missing:
            errs.append(f"{', '.join(missing)} missing")
        # numbers
        if "depth" in f:
            d = f["depth"]
            if isinstance(d, str) and d.strip().lower() in ("through", "thru"):
                f["depth"] = None
            else:
                v = _num(d)
                if v is None or v == 0:
                    errs.append(f"depth {d!r} is not a number or \"through\"")
                elif abs(v) > Z + max(20 * eps, 0.1 * Z):
                    errs.append(f"depth {abs(v):g} is more than the block's {Z:g}")
                else:
                    f["depth"] = None if abs(v) >= Z - eps / 10 else abs(v)
                    if kind == "face" and f["depth"] is None:
                        errs.append("depth takes the whole block")
        if kind == "engrave":
            f = {"height": 3.0 if norm["units"] == "mm" else 0.125, "depth": 0.13 if norm["units"] == "mm" else 0.005, "align": "center", **f}
            f["text"], f["align"] = str(f.get("text") or "").strip(), str(f["align"]).lower().replace("centre", "center")
            if f["depth"] is None:
                errs.append("depth is how deep the letters go below their surface")
            if not errs:
                try:
                    _font().strokes_of(f["text"], 1.0, f["align"])
                except ValueError as e:
                    errs.append(str(e))
        for k in ("dia", "width", "outer", "inner", "circle_dia", "radius", "r", "height"):
            if k in f:
                v = _num(f[k])
                if v is None or v < 0 or (v == 0 and k != "r"):
                    errs.append(f"{k} {f[k]!r} is not a size")
                else:
                    f[k] = v
        for k in ("center", "from", "to"):
            if k in f:
                p = _point(f[k])
                if p is None:
                    errs.append(f"{k} must be [x, y]")
                else:
                    f[k] = p
        if "size" in f:
            p = _point(f["size"])
            if p is None or min(p) <= 0:
                errs.append("size must be [along x, along y]")
            else:
                f["size"] = p
        if "at" in f:
            pts = [_point(p) for p in f["at"]] if isinstance(f["at"], (list, tuple)) and f["at"] and not _point(f["at"]) else [_point(f["at"])]
            if any(p is None for p in pts):
                errs.append("at must be a list of [x, y]")
            else:
                f["at"] = pts
        for k in ("angle", "start_angle"):
            if k in f:
                v = _num(f[k])
                if v is None:
                    errs.append(f"{k} is not a number")
                f[k] = v or 0.0
        for k, second in (("cbore", "depth"), ("csink", "angle")):
            if k in f:
                c = f[k] if isinstance(f[k], dict) else {}
                odd = [w for w in c if w not in ("dia", "diameter", second)]
                if odd:
                    errs.append(f"{k} does not know {', '.join(map(repr, odd))} (it takes dia and {second})")
                a, b = _num(c.get("dia", c.get("diameter"))), _num(c.get(second))
                if a is None or not b or ("dia" in f and isinstance(f["dia"], float) and a <= f["dia"]):
                    errs.append(f"{k} needs a dia above the hole's and {second}")
                else:
                    f[k] = {"dia": a, second: abs(b)}
                    if k == "cbore" and abs(b) >= (f["depth"] if isinstance(f.get("depth"), float) else Z) - eps / 10:
                        errs.append("cbore is as deep as the hole")
        if not errs:
            errs += _fits(f, X, Y, eps)
        if errs:
            wrong.append(f"feature {i} ({name}): " + "; ".join(errs))
            continue
        if kind == "bolt_circle":
            cx, cy = f.get("center", (X / 2, Y / 2))
            n, a0, rad = int(f["count"]), f.get("start_angle", 0.0), f["circle_dia"] / 2
            pts = [(cx + rad * math.cos(math.radians(a0 + 360 * k / n)), cy + rad * math.sin(math.radians(a0 + 360 * k / n))) for k in range(n)]
            f = {**{k: v for k, v in f.items() if k in ("dia", "depth", "cbore", "csink", *_OPTIONS.values())}, "type": "hole", "at": pts, "circle": (cx, cy, rad, n, a0)}
            off = [p for p in pts if not (-eps <= p[0] <= X + eps and -eps <= p[1] <= Y + eps)]
            if off:
                wrong.append(f"feature {i} (bolt_circle): {len(off)} of its holes are outside the block")
                continue
        # a turn of 90 degrees is only the other way round, and then its sides can be open at the block's edge
        if kind == "pocket" and f.get("angle"):
            turn = f["angle"] % 180
            if min(turn, 180 - turn) < 1e-6 or abs(turn - 90) < 1e-6:
                f["size"] = f["size"] if abs(turn - 90) > 1 else (f["size"][1], f["size"][0])
                del f["angle"]
        out.append(f)
    # depths count from the block's top: one that ends above the finished surface there was counted from somewhere else
    for f in out if not wrong else []:
        places = f["at"] if f["type"] == "hole" else [f["center"]] if f["type"] == "pocket" else [((f["from"][0] + f["to"][0]) / 2, (f["from"][1] + f["to"][1]) / 2)] if f["type"] == "slot" else []
        for p in places if f.get("depth") is not None else []:
            # a deeper hole or pocket inside a pocket or slot is a stepped one, no contradiction
            s = surface(out if f["type"] == "hole" else [g for g in out if g is f or g["type"] in ("face", "step", "outside")], f, p, X, Y)
            if s >= f["depth"] - eps / 10 and not (f["type"] == "pocket" and s == f["depth"]):
                wrong.append(f"the {f['type']} at {p[0]:g}, {p[1]:g} is {f['depth']:g} deep, but the surface there is already {s:g} down: depths count from the top of the block")
                break
    # letters stand on one flat surface: "down" is how far below the block's top that is, for each place
    for f in [g for g in out if g["type"] == "engrave"] if not wrong else []:
        f["down"] = []
        for p in f["at"]:
            pts = [q for s in _strokes(f, p) for q in _font().outline(s, 15, f["height"] / 4)]
            off = next((q for q in pts if not (0 <= q[0] <= X and 0 <= q[1] <= Y)), None)
            low = {round(_level(out, q, X, Y), 6): q for q in pts}
            if off:
                wrong.append(f"the engraving \"{f['text']}\" at {p[0]:g}, {p[1]:g} runs over the edge of the block, at {off[0]:.4g}, {off[1]:.4g}")
            elif math.inf in low or len(low) > 1:
                a = low.get(math.inf) or low[max(low)]
                wrong.append(f"the engraving \"{f['text']}\" at {p[0]:g}, {p[1]:g} is not all on one flat surface: at {a[0]:.4g}, {a[1]:.4g} there is {'a hole' if math.inf in low else 'an edge'}. Move it or make it smaller")
            else:
                f["down"].append(next(iter(low)))
    # what one outline leaves standing another must not take away
    raised = [(f["center"], f.get("size") or (f["dia"], f["dia"])) for f in out if f["type"] == "outside"]
    for i, (c, s) in enumerate(raised):
        for c2, s2 in raised[i + 1:]:
            if not (all(abs(c[a] - c2[a]) + s[a] / 2 <= s2[a] / 2 + eps for a in (0, 1)) or all(abs(c[a] - c2[a]) + s2[a] / 2 <= s[a] / 2 + eps for a in (0, 1))):
                wrong.append("two raised outlines beside each other: each cuts the other away. Ask which one is meant, or write the program with write_dp_program")
    if wrong:
        raise ValueError("nothing was made. " + ". ".join(wrong) + f". The block is {X:g} x {Y:g} x {Z:g}; positions count from its left front corner.")
    return out


def plain(feats: list[dict]) -> list[dict]:
    """read()'s features in the one spelling of FORMAT, for whoever changes a number in them: read() gives the same again."""
    said = {v: k for k, v in _OPTIONS.items() if k in ("tool", "stepdown", "feed", "plunge_feed", "peck", "finish_allow", "walls_only")}
    listed = lambda v: [listed(q) for q in v] if isinstance(v, (list, tuple)) else v
    out = []
    for f in feats:
        g = {said.get(k, k): listed(v) for k, v in f.items() if k not in ("circle", "down")}
        if "depth" in g and g["depth"] is None:
            g["depth"] = "through"
        if "circle" in f:
            cx, cy, rad, n, a0 = f["circle"]
            g.pop("at")
            g.update(type="bolt_circle", center=[cx, cy], circle_dia=2 * rad, count=n, start_angle=a0)
        out.append(g)
    return out


def _font() -> Any:
    import stick_font
    return stick_font


def _strokes(f: dict, p: tuple[float, float]) -> list:
    """an engraving's letters at one of its places"""
    font = _font()
    return font.placed(font.strokes_of(f["text"], f["height"], f["align"]), p, f.get("angle") or 0.0)


def _level(feats: list[dict], p: tuple[float, float], X: float, Y: float) -> float:
    """How far below the block's top the finished surface is at a place; infinite where it is cut through."""
    cut = [{**g, "depth": math.inf if g["depth"] is None else g["depth"], **({"dia": max(q["dia"] for q in (g, g.get("cbore"), g.get("csink")) if q)} if g["type"] == "hole" else {})} for g in feats]
    return surface(cut, {}, p, X, Y)


def _fits(f: dict, X: float, Y: float, eps: float) -> list[str]:
    def inside(p: tuple[float, float]) -> bool:
        return -eps <= p[0] <= X + eps and -eps <= p[1] <= Y + eps
    k = f["type"]
    if k == "hole":
        off = [p for p in f["at"] if not inside(p)]
        return [f"{len(off)} of {len(f['at'])} holes are outside the block, first at {off[0][0]:g}, {off[0][1]:g}"] if off else []
    if k == "engrave":
        return ["its middle is outside the block"] if not all(map(inside, f["at"])) else []
    if k == "bolt_circle":
        n = _num(f["count"])
        return [] if n and n >= 1 and n == int(n) else ["count must be a whole number"]
    if k in ("pocket", "ring", "outside") and "center" in f and not inside(f["center"]):
        return ["its center is outside the block"]
    if k == "outside" and ("size" in f) == ("dia" in f):
        return ["needs either size or dia"]
    if "size" in f and f.get("r", 0) > min(f["size"]) / 2 + eps:
        return ["r is more than half the shorter side"]
    if k == "ring" and f["outer"] <= f["inner"]:
        return ["outer must be more than inner"]
    if k == "step":
        s = [f["sides"]] if isinstance(f["sides"], str) else list(f["sides"] or [])
        f["sides"] = [str(v).lower() for v in s]
        if not s or any(v not in SIDES for v in f["sides"]):
            return [f"sides must be of {', '.join(SIDES)}"]
        if any(f["width"] >= (X if v in ("left", "right") else Y) for v in f["sides"]):
            return ["width is as much as the block"]
    if k == "slot":
        if math.dist(f["from"], f["to"]) < eps:
            return ["from and to are the same place"]
        (ax, ay), (bx, by), m = f["from"], f["to"], f["width"] / 2
        if not any(-m < ax + (bx - ax) * i / 100 < X + m and -m < ay + (by - ay) * i / 100 < Y + m for i in range(101)):
            return ["it lies outside the block"]
    if k == "face" and "dia" in f and (f["dia"] < min(X, Y) - eps or math.dist(f.get("center", (X / 2, Y / 2)), (X / 2, Y / 2)) > eps):
        return ["dia is only for a round block as wide as it; a round spot is a hole with a depth"]
    return []


# ------------------------------------------------------------------------------------------- tools
def _tool_number(req: Any) -> int | None:
    if isinstance(req, bool) or req is None:
        return None
    if isinstance(req, int):
        return req
    m = re.search(r"\bt\s*(\d+)\b", str(req), re.I) or re.fullmatch(r"\s*(\d+)\s*", str(req))
    return int(m.group(1)) if m else None


def shop_tools(tools: list | None, units: str) -> list[dict]:
    """The table's tools with their diameters in the part's units (the table is in inches) and what each is for."""
    from tool_profile import cutting_edge, parse_tool_profile, tool_use
    k = 25.4 if units == "mm" else 1.0
    out = []
    for t in tools or [{"tool": 3, "diameter": 0.25}]:
        get = t.get if isinstance(t, dict) else (lambda key, d=None, t=t: getattr(t, key, d))
        num, dia, text = int(get("tool", 0) or 0), float(get("diameter", 0) or 0), str(get("comment", "") or "")
        if num <= 0 or dia <= 0:
            continue
        prof = parse_tool_profile(text, dia)
        use = tool_use(text, prof["shape"])
        out.append({"tool": num, "dia": dia * k, "use": use, "mill": use in ("mill", ""), "drill": prof["tip_angle"] or 118.0 if use == "drill" else None,
                    "shape": prof["shape"], "angle": prof["tip_angle"], "sink": "countersink" in text.lower(),
                    "cone": prof["tip_angle"] if use in ("chamfer", "spot") and prof["shape"] == "chamfer" else None, "tip": prof["tip_dia"] * k, "flutes": prof["flutes"],
                    "edge": cutting_edge(text, use, str(get("edge", "") or ""))})
    return out


def _speeds(norm: dict, t: dict, max_rpm: float, spindle: dict | None = None) -> dict[str, float]:
    from cad_cam_engine import default_cutting_params
    return default_cutting_params(norm["material"], t["dia"], units=norm["units"], use={"drill": "drill", "chamfer": "chamfer", "spot": "chamfer"}.get(t["use"], "mill"), flutes=t["flutes"], max_rpm=max_rpm, edge=t.get("edge", "hss"), spindle=spindle)


def speeds(norm: dict, tools: list | None, number: int, dia: float, max_rpm: float = 0, spindle: dict | None = None) -> dict[str, float]:
    """Speed, feeds and depth per pass of a tool in this part's material."""
    return _speeds(norm, next((t for t in shop_tools(tools, norm["units"]) if t["tool"] == number), {"dia": dia, "use": "", "flutes": 0}), max_rpm, spindle)


def carbide_words(tools: list | None, number: int) -> str:
    """"T7 0.500 CARBIDE 1/2 END MILL" for a tool that is, as the page's own programs have it; "" for any other."""
    t = next((q for q in shop_tools(tools, "inch") if q["tool"] == number), None)
    if t is None or t["edge"] != "carbide":
        return ""
    raw = next(q for q in tools if int((q.get("tool") if isinstance(q, dict) else getattr(q, "tool", 0)) or 0) == number)
    text = str((raw.get("comment") if isinstance(raw, dict) else getattr(raw, "comment", "")) or "")
    name = re.split(r"[,(]", re.sub(r"(?i)\b(?:solid )?carbide\b", "", re.sub(r"\[[^\]]*\]", "", text)))[0]
    return re.sub(r"[^A-Z0-9 ./#-]", " ", " ".join(f"T{number} {t['dia']:.3f} CARBIDE {name}".split()).upper())[:60]


class _Shop:
    def __init__(self, tools: list | None, units: str):
        self.k = 25.4 if units == "mm" else 1.0
        self.unit = "mm" if units == "mm" else "in"
        self.all = shop_tools(tools, units)
        self.notes: list[str] = []

    def note(self, text: str) -> None:
        if text not in self.notes:
            self.notes.append(text)

    def size(self, v: float) -> str:
        return f"{round(v, 2 if self.k > 1 else 4):g} {self.unit}"

    def named(self, req: Any) -> dict | None:
        """The tool the request names, by number or by size ('3/8 end mill')."""
        if req in (None, ""):
            return None
        num = _tool_number(req)
        if num is not None:
            t = next((t for t in self.all if t["tool"] == num), None)
            if t is None:
                self.note(f"T{num} is not in the tool table: another was taken")
            return t
        from cad_cam_engine import parse_diameter_from_text
        want = parse_diameter_from_text(str(req), units="inch")
        mills = [t for t in self.all if t["mill"]]
        if want is None or not mills:
            return None
        best = min(mills, key=lambda t: abs(t["dia"] - want * self.k))
        if abs(best["dia"] - want * self.k) < 0.002 * self.k:
            return best
        self.note(f"no {str(req).strip()} in the tool table: another was taken")
        return None

    def mill(self, most: float, req: Any, what: str, like: float = 0.5) -> dict:
        """An end mill of at most `most`: the named one if it fits, else the largest up to `like` inches."""
        t = self.named(req)
        if t is not None:
            if t["mill"] and t["dia"] <= most + 1e-6:
                return t
            self.note(f"T{t['tool']} ({self.size(t['dia'])}) does not fit {what}: another was taken")
        fit = [t for t in self.all if t["mill"] and t["dia"] <= most + 1e-6]
        fit = [t for t in fit if t["use"] == "mill" and t["dia"] > 0.6 * min(most, like * self.k)] or fit      # one that is called an end mill, if it is not much smaller
        if not fit:
            small = min((t["dia"] for t in self.all if t["mill"]), default=0)
            raise ValueError(f"{what} needs an end mill of {self.size(most)} or less; the smallest in the tool table is {self.size(small)}")
        nice = [t for t in fit if t["dia"] <= like * self.k + 1e-6] or [min(fit, key=lambda t: t["dia"])]
        return max(nice, key=lambda t: (t["dia"], -t["tool"]))

    def engraver(self, depth: float, wide: float, req: Any, room: Any) -> tuple[dict, float]:
        """The tool for letters whose lines may be this wide, and how wide it makes them: as engraveCuts() in
        planner/letters/part_engrave.js has it. room(t, reach): whether it can get there, reach(up) being its radius that far over its tip."""
        fine = {"engrave": 0.0, "chamfer": 0.3, "spot": 0.5, "ball": 1.2}

        def kind(t: dict) -> str:
            return "ball" if t["shape"] == "ball" and t["use"] == "other" else t["use"]

        def width(t: dict) -> float:
            d, cone = t["dia"], math.tan(math.radians(t["angle"] / 2)) if t["shape"] == "chamfer" and t["angle"] > 5 else 0.0
            if kind(t) not in fine or t["sink"]:
                return math.inf
            if cone:
                return t["tip"] + 2 * depth * cone if (d - t["tip"]) / 2 / cone >= depth + 0.005 * self.k else math.inf
            if t["shape"] == "ball":
                low = min(depth, d / 2)
                return 2 * math.sqrt(low * (d - low)) if d < 0.13 * self.k and depth <= d else math.inf
            return d if t["shape"] == "flat" and t["use"] == "engrave" and depth <= 2 * d else math.inf

        def reach(t: dict) -> Any:
            return lambda up: min(t["dia"] / 2, t["tip"] / 2 + up * math.tan(math.radians(t["angle"] / 2))) if t["shape"] == "chamfer" else t["dia"] / 2
        fit = [t for t in self.all if width(t) <= wide + 1e-6]
        if not fit:
            best = min(self.all, key=width, default=None)
            more = f"; T{best['tool']} makes them {self.size(width(best))} wide" if best and width(best) < math.inf else ""
            raise ValueError(f"letters with lines of {self.size(wide)} or less at {self.size(depth)} deep need an engraving tool, a small chamfer mill or a spot drill: none in the tool table is that fine{more}. Bigger letters, or add one on TOOLS with \"[CHAMFER 60] engraving tool\" in its comment")
        fit.sort(key=lambda t: fine[kind(t)] + abs(math.log2(width(t) / (0.45 * wide))) + 0.15 * abs(math.log2(t["dia"] / self.k / 0.25)))
        own = self.named(req)
        if own is not None and own in fit:
            fit.insert(0, own)
        elif own is not None:
            self.note(f"T{own['tool']} ({self.size(own['dia'])}) does not engrave these letters: another was taken")
        t = next((t for t in fit if room(reach(t))), None)
        if t is None:
            raise ValueError("the walls beside the engraving leave no tool in the table room: move it to the middle or make it smaller")
        return t, width(t)

    def drill(self, dia: float, req: Any, flat: bool = False, own: bool = False) -> dict | None:
        """A tool of the hole's own size: a drill (not for a flat floor), or an end mill up to 1/2. own: the operator named req for this hole."""
        same = [t for t in self.all if ((t["drill"] and not flat) or t["mill"]) and abs(t["dia"] - dia) <= 0.0015 * self.k and (t["drill"] or t["dia"] <= 0.5 * self.k + 1e-6)]
        num = _tool_number(req)
        best = min(same, key=lambda t: (t["tool"] != num, round(abs(t["dia"] - dia), 5), t["drill"] is None, t["tool"]), default=None)
        if best and own:
            named = self.named(req)
            if named and named["tool"] != best["tool"]:
                self.note(f"T{named['tool']} ({self.size(named['dia'])}) does not fit a hole of {self.size(dia)}: T{best['tool']} was taken")
        return best


# ------------------------------------------------------------------------------------------ program
def surface(feats: list[dict], f: dict, p: tuple[float, float], X: float, Y: float) -> float:
    """How far below the block's top the finished surface is around a hole at p: what faces, steps, pockets and outlines took off there."""
    deep = 0.0
    for g in feats:
        d = g.get("depth")
        if g is f or d is None or d <= deep or g["type"] == "engrave":
            continue
        k = g["type"]
        if k == "face":
            over = True
        elif k == "step":
            w = g["width"]
            over = any({"left": p[0] < w, "right": p[0] > X - w, "front": p[1] < w, "back": p[1] > Y - w}[s] for s in g["sides"])
        elif k == "hole":
            over = g["dia"] > f.get("dia", 0) and any(math.dist(p, q) < g["dia"] / 2 for q in g["at"])
        elif k == "slot":
            (ax, ay), (bx, by) = g["from"], g["to"]
            s = max(0.0, min(1.0, ((p[0] - ax) * (bx - ax) + (p[1] - ay) * (by - ay)) / math.dist(g["from"], g["to"]) ** 2))
            over = math.dist(p, (ax + (bx - ax) * s, ay + (by - ay) * s)) < g["width"] / 2
        elif k == "ring":
            over = g["inner"] / 2 < math.dist(p, g["center"]) < g["outer"] / 2
        else:
            a = math.radians(g.get("angle") or 0)
            x, y = p[0] - g["center"][0], p[1] - g["center"][1]
            x, y = x * math.cos(a) + y * math.sin(a), y * math.cos(a) - x * math.sin(a)
            inside = math.hypot(x, y) < g["dia"] / 2 if g.get("dia") else abs(x) < g["size"][0] / 2 and abs(y) < g["size"][1] / 2
            over = inside if k == "pocket" else not inside
        if over:
            deep = d
    return deep


def plan(norm: dict, feats: list[dict], tools: list | None, max_rpm: float = 0, spindle: dict | None = None) -> tuple[list[tuple[int, float, list]], list[str]]:
    """The cuts, as (tool, its diameter in the part's units, blocks), and notes for the operator."""
    from cad_cam_engine import _fmt_num as n, material_of
    from console_core import ProgBlock as B

    units, mm = norm["units"], norm["units"] == "mm"
    X, Y, Z = (float(norm["stock"][k]) for k in "xyz")
    bx, by = (-X / 2, -Y / 2) if norm["origin"] == "center" else (0.0, 0.0)
    safe, past = (3.0, 0.5) if mm else (0.1, 0.02)
    shop = _Shop(tools, units)
    ops: list[tuple[int, float, list]] = []
    known: dict[int, dict[str, float]] = {}
    last: list[tuple[int, float, list]] = []          # countersinks: only when every hole is there
    marks: list[tuple[int, float, list]] = []         # letters: on finished surfaces
    if material_of(norm["material"]) is None:
        shop.note(f"the material '{norm['material']}' is not known here: the slowest speeds are used")

    def mill_op(t: dict, z: float, blocks: list, what: str) -> None:
        if z > 4.5 * t["dia"]:
            shop.note(f"T{t['tool']} ({shop.size(t['dia'])}) goes {shop.size(z)} deep for {what}, over 4 times its diameter: check that it reaches and holds")
        ops.append((t["tool"], t["dia"], blocks))

    def rapid(x: float, y: float) -> Any:
        return B("0", {"X": n(x + bx), "Y": n(y + by), "Z": n(safe), "G": "0"})

    up = B("0", {"Z": n(safe), "G": "0"})

    for f in feats:
        kind, req = f["type"], f.get("tool", norm.get("default_tool"))
        depth = f.get("depth")
        bottom = Z + past if depth is None else depth

        def cuts(t: dict, f: dict = f) -> dict:
            cp = known.setdefault(t["tool"], _speeds(norm, t, max_rpm, spindle))
            return {"k": abs(_num(f.get("stepdown")) or cp["stepdown"]), "f": _num(f.get("feed")) or cp["feed"], "p": _num(f.get("plunge")) or cp["plunge"], "j": cp["overlap"], "v": cp["finish_feed"]}

        def event(t: dict, z: float, pocket: bool, side: tuple[str, str], f: dict = f) -> dict:
            c = cuts(t)
            w = {"Z": n(-z), "W": n(safe), "O": n(safe), "G": "7" if pocket else "0", "C": side[0], "D": side[1], "K": n(c["k"]), "P": n(c["p"], 2), "F": n(c["f"], 2)}
            if pocket:
                w["J"] = n(c["j"], 3)
            fin = _num(f.get("finish"))
            if fin and pocket:
                w["L"] = n(fin) + ("/" if f.get("walls_only") else "")
                w["V"] = n(c["v"], 2)
            return w

        def levels(t: dict, z: float) -> list[float]:
            m = max(1, math.ceil(z / cuts(t)["k"] - 1e-6))
            return [z * (i + 1) / m for i in range(m)]

        def round_hole(at: list, dia: float, z: float, what: str, ring: tuple | None = None, flat: bool = False) -> None:
            t = shop.drill(dia, req, flat, own=bool(f.get("tool")))
            if t and t["drill"] and not flat and z < Z and z + t["dia"] / 2 / math.tan(math.radians(t["drill"] / 2)) > Z - 0.01 * shop.k:
                shop.note(f"the point of a drill would come out of the bottom at {shop.size(z)} deep: the hole of {shop.size(dia)} is milled")
                t = shop.drill(dia, None, True)
            c = cuts(t) if t else None
            if t:
                tip = t["dia"] / 2 / math.tan(math.radians(t["drill"] / 2)) if t["drill"] else 0.0
                f.setdefault("tip", tip)
                zz = z + tip
                peck = abs(_num(f.get("peck")) or min(zz, max(0.08 * shop.k, 0.5 * t["dia"])))
                hole = {"Z": n(-zz), "W": n(safe), "G": "3", "K": n(peck), "F": n(c["p"], 2)}
                if ring:
                    cx, cy, rad, count, a0 = ring
                    blocks = [B("5", {"X": n(cx + bx), "Y": n(cy + by), "R": n(rad), "A": n(a0, 2), "H": str(count), **hole})]
                else:
                    blocks = [B("0", {"X": n(x + bx), "Y": n(y + by), **(hole if i == 0 else {})}) for i, (x, y) in enumerate(at)]
                ops.append((t["tool"], t["dia"], [*blocks, up]))
                return
            t = shop.mill(max(0.8 * dia, min(dia - 0.004 * shop.k, 0.1251 * shop.k)), req, f"{what} of {shop.size(dia)}")
            blocks = []
            for x, y in at:
                blocks += [rapid(x, y), B("4", {"X": n(x + bx), "Y": n(y + by), "R": n(dia / 2), **event(t, z, True, ("1", "1"))})]
            mill_op(t, z, blocks, what)

        def bands(t: dict, sides: dict[str, float], z: float) -> list:
            """Straight passes along the block's edges, from outside in, plunging beside the block."""
            c, d, out = cuts(t), t["dia"], []
            run = d / 2 + safe
            for side, m in sides.items():
                if m <= 1e-6:
                    continue
                at = [m - d / 2]
                while at[-1] - d / 2 > 1e-6:
                    at.append(at[-1] - 0.6 * d)
                for a in reversed(at):
                    a = max(a, -d / 2 + 0.05 * d) if a != m - d / 2 else a
                    if side in ("left", "right"):
                        x = a if side == "left" else X - a
                        p = [(x, -run), (x, Y + run)]
                    else:
                        y = a if side == "front" else Y - a
                        p = [(-run, y), (X + run, y)]
                    out.append(rapid(*p[0]))
                    for i, zz in enumerate(levels(t, z)):
                        q = p[(i + 1) % 2]
                        out += [B("1", {"Z": n(-zz), "F": n(c["p"], 2)}), B("1", {"X": n(q[0] + bx), "Y": n(q[1] + by), "F": n(c["f"], 2)})]
                    out.append(up)
            return out

        def path(t: dict, loops: list[list[tuple]], z: float) -> list:
            """Closed or open paths, one after the other at each depth. A move: (x, y) or (x, y, i, j) round i, j counterclockwise."""
            c, out = cuts(t), [rapid(*loops[0][0][:2])]
            for li, zz in enumerate(levels(t, z)):
                if li and len(loops) == 1 and loops[0][0][:2] != loops[0][-1][:2]:
                    loops = [list(reversed(loops[0]))]                      # there and back again
                elif li and len(loops) > 1:
                    out.append(B("1", {"X": n(loops[0][0][0] + bx), "Y": n(loops[0][0][1] + by), "F": n(c["f"], 2)}))
                out.append(B("1", {"Z": n(-zz), "F": n(c["p"], 2)}))
                for loop in loops:
                    for m in loop if loop is not loops[0] else loop[1:]:
                        w = {"X": n(m[0] + bx), "Y": n(m[1] + by)}
                        out.append(B("2", {**w, "I": n(m[2] + bx), "J": n(m[3] + by), "D": "1", "F": n(c["f"], 2)}) if len(m) == 4 else B("1", {**w, "F": n(c["f"], 2)}))
            return [*out, up]

        if kind == "hole":
            if f.get("cbore"):
                round_hole(f["at"], f["cbore"]["dia"], f["cbore"]["depth"], "a counterbore", flat=True)
                f.pop("tip", None)
            round_hole(f["at"], f["dia"], bottom, "a hole", f.get("circle"))
            if f.get("csink"):
                a, d = f["csink"]["angle"], f["csink"]["dia"]
                t = next((t for t in shop.all if t["cone"] and abs(t["cone"] - a) < 0.01 and t["dia"] >= d - 1e-6 and t["tip"] <= f["dia"] + 1e-6), None)
                if t is None:
                    raise ValueError(f"a {a:g} degree countersink of {shop.size(d)}: no such tool in the table")
                f["from_top"] = [surface(feats, f, p, X, Y) for p in f["at"]]
                cone = (d - t["tip"]) / 2 / math.tan(math.radians(a / 2))
                last.append((t["tool"], t["dia"], [*(B("0", {"X": n(x + bx), "Y": n(y + by), "Z": n(-(s + cone)), "W": n(safe), "G": "1", "F": n(cuts(t)["p"], 2)}) for (x, y), s in zip(f["at"], f["from_top"])), up]))
        elif kind == "pocket":
            (cx, cy), (w, h) = f["center"], f["size"]
            most = 0.9 * min(w, h)
            if f.get("r") is not None:
                if f["r"] <= 0:
                    raise ValueError("a pocket with square corners can't be milled: ask for the corner radius")
                most = min(most, 2 * f["r"])
            t = shop.mill(most, req, "the pocket" + (f" with corner radius {shop.size(f['r'])}" if f.get("r") is not None else ""))
            r = f["r"] = min(min(w, h) / 2, f["r"] if f.get("r") is not None else 0.52 * t["dia"])
            if not f.get("angle"):
                # a side on the block's edge is open: the tool runs out there, or the round corners would be left standing
                eps = 0.002 * shop.k
                x0, x1, y0, y1 = cx - w / 2, cx + w / 2, cy - h / 2, cy + h / 2
                x0, x1, y0, y1 = (x0 if x0 > eps else x0 - r), (x1 if x1 < X - eps else x1 + r), (y0 if y0 > eps else y0 - r), (y1 if y1 < Y - eps else y1 + r)
                (cx, cy), (w, h) = f["center"], f["size"] = ((x0 + x1) / 2, (y0 + y1) / 2), (x1 - x0, y1 - y0)
                mill_op(t, bottom, [rapid(cx - w / 2, cy - h / 2), B("3", {"X": n(w), "Y": n(h), "R": n(r), **event(t, bottom, True, ("1", "1"))})], "a pocket")
            else:
                loops, off, a = [], t["dia"] / 2, math.radians(f["angle"])
                while True:
                    u, v = w / 2 - off, h / 2 - off
                    if min(u, v) <= 1e-6:                     # what is left in the middle is a line, or a point
                        p = max(u, 0), max(v, 0)
                        loops.append([(-p[0], -p[1]), p] if max(p) > 1e-6 else [(0.0, 0.0)])
                        break
                    q = max(0.0, min(r - off, u, v))
                    loop = [(-u + q, -v), (u - q, -v), (u, -v + q, u - q, -v + q), (u, v - q), (u - q, v, u - q, v - q), (-u + q, v), (-u, v - q, -u + q, v - q), (-u, -v + q), (-u + q, -v, -u + q, -v + q)]
                    loops.append([m if q > 1e-6 else m[:2] for m in loop])
                    if min(u, v) <= t["dia"] / 2:
                        break
                    off += 0.6 * t["dia"]

                def turn(x: float, y: float) -> tuple[float, float]:
                    return cx + x * math.cos(a) - y * math.sin(a), cy + x * math.sin(a) + y * math.cos(a)
                loops = [[(*turn(*m[:2]), *(turn(*m[2:]) if len(m) == 4 else ())) for m in loop] for loop in reversed(loops)]
                mill_op(t, bottom, path(t, loops, bottom), "a pocket")
        elif kind == "slot":
            (ax, ay), (ex, ey), w = f["from"], f["to"], f["width"]
            t = shop.mill(w + 0.0015 * shop.k, req, f"the slot of {shop.size(w)}", like=1.0)
            ln = math.dist(f["from"], f["to"])
            ux, uy = (ex - ax) / ln, (ey - ay) / ln
            offs = [max(0.0, (w - t["dia"]) / 2)]
            while offs[-1] > t["dia"] / 2:
                offs.append(max(0.0, offs[-1] - 0.6 * t["dia"]))
            loops = []
            for o in reversed(offs):
                if o < 0.0005 * shop.k:
                    loops.append([(ax, ay), (ex, ey)])
                    continue
                nx, ny = -uy * o, ux * o
                loops.append([(ax - nx, ay - ny), (ex - nx, ey - ny), (ex + nx, ey + ny, ex, ey), (ax + nx, ay + ny), (ax - nx, ay - ny, ax, ay)])
            mill_op(t, bottom, path(t, loops, bottom), "a slot")
        elif kind == "ring":
            (cx, cy), gap = f["center"], (f["outer"] - f["inner"]) / 2
            t = shop.mill(gap + 0.0015 * shop.k, req, f"the groove of {shop.size(gap)}")
            a, b = f["inner"] / 2 + t["dia"] / 2, f["outer"] / 2 - t["dia"] / 2
            m = max(0, math.ceil((b - a) / (0.6 * t["dia"]) - 1e-6))
            radii = [(a + b) / 2] if b - a < 0.0005 * shop.k else [a + (b - a) * i / m for i in range(m + 1)]
            if depth is None:
                shop.note("a groove cut through leaves a loose disc in the middle: hold it, or ask for a hole instead")
            mill_op(t, bottom, [b2 for rr in radii for b2 in (rapid(cx, cy), B("4", {"X": n(cx + bx), "Y": n(cy + by), "R": n(rr), **event(t, bottom, False, ("0", "1"))}))], "a groove")
        elif kind == "step":
            t = shop.mill(1.0 * shop.k, req, "the step", like=0.75)
            mill_op(t, bottom, bands(t, {s: f["width"] for s in f["sides"]}, bottom), "a step")
        elif kind == "outside":
            (cx, cy), size = f["center"], f.get("size") or (f["dia"], f["dia"])
            if depth is None:
                shop.note("everything around the part is cut through: hold it from inside")
            t = shop.mill(1.0 * shop.k, req, "the outside", like=0.75)
            d = t["dia"]
            r = f["dia"] / 2 if f.get("dia") else f.get("r", 0.0)
            left, front = cx - size[0] / 2, cy - size[1] / 2
            blocks = bands(t, {"left": left, "right": X - left - size[0], "front": front, "back": Y - front - size[1]}, bottom)
            # what the straight passes leave beside round corners, from outside in, and last the outline itself
            more = []
            off = d / 2 + 0.6 * d
            while off - 0.6 * d + d / 2 < r * (math.sqrt(2) - 1):
                more.append(off)
                off += 0.6 * d
            for o in reversed(more):
                w = event(t, bottom, False, ("0", "0"))
                blocks += [rapid(cx, cy), B("4", {"X": n(cx + bx), "Y": n(cy + by), "R": n(r + o), **w})] if f.get("dia") else [rapid(left - o, front - o), B("3", {"X": n(size[0] + 2 * o), "Y": n(size[1] + 2 * o), "R": n(r + o), **w})]
            w = event(t, bottom, False, ("1", "0"))              # clockwise with the tool on its left: outside, climbing
            blocks += [rapid(cx, cy), B("4", {"X": n(cx + bx), "Y": n(cy + by), "R": n(r), **w})] if f.get("dia") else [rapid(left, front), B("3", {"X": n(size[0]), "Y": n(size[1]), "R": n(r), **w})]
            mill_op(t, bottom, blocks, "the outside")
        elif kind == "engrave":
            from cad_cam_engine import CUTTING, default_cutting_params, tool_word
            font, tall = _font(), f["height"]
            top = {p: surface([g for g in feats if g["type"] == "face"], f, p, X, Y) for p in f["at"]}

            def room(reach: Any, f: dict = f, top: dict = top) -> bool:
                """whether no metal beside a lower surface is in the tool's way"""
                for p, s in zip(f["at"], f["down"]):
                    r = reach(s - top[p] + f["depth"])
                    if s > top[p] + 1e-9 and any(_level(feats, (x + r * math.cos(a * math.pi / 4), y + r * math.sin(a * math.pi / 4)), X, Y) < s - 1e-6
                                                 for q in _strokes(f, p) for x, y in font.outline(q, 30, f["height"] / 4) for a in range(8)):
                        return False
                return True
            t, w = shop.engraver(depth, font.WIDE * tall, req, room)
            cp = default_cutting_params(norm["material"], w, units=units, use="mill", flutes=t["flutes"], max_rpm=max_rpm, edge=t["edge"], spindle=spindle)
            feed = _num(f.get("feed")) or cp["feed"]
            down = _num(f.get("plunge")) or max(0.1 * shop.k, round(0.4 * feed, 1))
            blocks = [] if int(cp["rpm"]) == int(_speeds(norm, t, max_rpm, spindle)["rpm"]) else [B("9", {"T": tool_word(t["tool"]), "S": str(int(cp["rpm"])), "M": "3"})]
            count = max(1, math.ceil(depth / CUTTING[material_of(norm["material"]) or "titanium"]["deep"] / (t["dia"] / 2 if t["shape"] == "ball" else 0.02 * shop.k) - 1e-6))
            for p, s in zip(f["at"], f["down"]):
                low = n(0.05 * shop.k - s) if abs(s - top[p]) < 1e-9 else n(safe)            # between two strokes: over a pocket's walls, or just over the top
                at = None
                for q in _strokes(f, p):
                    ends = [q, [q[-1][:2], *([*a[:2], *b[2:4], -b[4]] if len(b) == 5 else a[:2] for a, b in zip(q[-2::-1], q[:0:-1]))]]
                    if at is not None and math.dist(at, q[-1][:2]) < math.dist(at, q[0]) - 1e-9:
                        ends.reverse()
                    x, y = ends[0][0]
                    blocks += [B("0", {"X": n(x + bx), "Y": n(y + by), "Z": low if at else n(safe), "G": "0"}), B("0", {"Z": n(0.02 * shop.k - s), "G": "0"})]
                    for i in range(count):
                        line = ends[i % 2]
                        blocks.append(B("1", {"Z": n(-s - depth * (i + 1) / count), "F": n(down, 2)}))
                        for m in line[1:]:
                            to = {"X": n(m[0] + bx), "Y": n(m[1] + by)}
                            blocks.append(B("2", {**to, "I": n(m[2] + bx), "J": n(m[3] + by), "D": "1" if m[4] > 0 else "0", "F": n(feed, 2)}) if len(m) == 5 else B("1", {**to, "F": n(feed, 2)}))
                        at = line[-1][:2]
                    blocks.append(B("0", {"Z": low, "G": "0"}))
                blocks.append(up)
            shop.note(f"T{t['tool']} engraves \"{f['text'][:30]}\" with lines {shop.size(w)} wide" + (", its point taken as sharp" if t["shape"] == "chamfer" and not t["tip"] else ""))
            marks.append((t["tool"], t["dia"], blocks))
        elif kind == "face":
            t = shop.mill(2.0 * shop.k, req, "the top", like=1.0)
            d = t["dia"]
            edge = max(0.55 * d, 0.05 * shop.k)
            w = event(t, bottom, True, ("1", "1"))
            w["J"] = n(max(cuts(t)["j"], 0.15 * d), 3)
            if f.get("dia"):
                cx, cy = f.get("center", (X / 2, Y / 2))
                blocks = [rapid(cx, cy), B("4", {"X": n(cx + bx), "Y": n(cy + by), "R": n(f["dia"] / 2 + edge), **w}), up]
            else:
                blocks = [rapid(-edge, -edge), B("3", {"X": n(X + 2 * edge), "Y": n(Y + 2 * edge), "R": n(min(0.45 * min(X, Y), 0.52 * d)), **w}), up]
            ops.append((t["tool"], d, blocks))
    return ops + last + marks, shop.notes


# -------------------------------------------------------------------------------------------- model
def script(norm: dict, feats: list[dict]) -> str:
    """The part as build123d code: build_part() gives it with program zero at the origin."""
    X, Y, Z = (float(norm["stock"][k]) for k in "xyz")
    bx, by = (-X / 2, -Y / 2) if norm["origin"] == "center" else (0.0, 0.0)
    out = [
        f'"""{norm["name"]}: {X:g} x {Y:g} x {Z:g} {norm["units"]}, {norm["material"]}. Zero is the block\'s {"center" if norm["origin"] == "center" else "left front corner"}, on its top."""',
        "import argparse", "import json", "import math", "from pathlib import Path", "from build123d import *", "",
        f"UNITS = {norm['units']!r}", f"STOCK_X, STOCK_Y, STOCK_Z = {X!r}, {Y!r}, {Z!r}", f"TO_INCH = {(1 / 25.4 if norm['units'] == 'mm' else 1.0)!r}",
        "THROUGH = STOCK_Z + 1", "TOP = (Align.CENTER, Align.CENTER, Align.MAX)        # from the top down", "", "", "def build_part():", "    with BuildPart() as part:",
        "        with Locations((%s, %s, 0)):" % (("0", "0") if norm["origin"] == "center" else ("STOCK_X / 2", "STOCK_Y / 2")),
        "            Box(STOCK_X, STOCK_Y, STOCK_Z, align=TOP)",
    ]
    mid = (X / 2, Y / 2)

    def at(*pts: tuple, z: float = 0.0) -> str:
        return "        with Locations(" + ", ".join(f"({p[0] + bx:.4f}, {p[1] + by:.4f}, {z:.4f})" for p in pts) + "):"

    for i, f in enumerate(feats, 1):
        k, d = f["type"], f.get("depth")
        if k == "engrave":
            continue                    # not in the shape: declared in engravings()
        deep = "THROUGH" if d is None else f"{d:.4f}"
        cut = "align=TOP, mode=Mode.SUBTRACT)"

        def sketch(*lines: str, i: int = i, deep: str = deep) -> None:
            out.extend(["        with BuildSketch() as s%d:" % i, *("            " + ln for ln in lines), f"        extrude(s{i}.sketch, amount=-{deep}, mode=Mode.SUBTRACT)" if deep != "THROUGH" else f"        extrude(s{i}.sketch, amount=-THROUGH, mode=Mode.SUBTRACT)"])

        def here(p: tuple) -> str:
            return f"with Locations(({p[0] + bx:.4f}, {p[1] + by:.4f})):"
        out.append(f"        # {i}: " + {"hole": f"{len(f.get('at', []))} hole{'s' if len(f.get('at', [])) != 1 else ''}", "outside": "all around this outline", "face": "the top"}.get(k, k))
        if k == "hole":
            out += [at(*f["at"]), f"            Cylinder({f['dia'] / 2:.4f}, {deep}, {cut}"]
            if f.get("tip") and d is not None:
                out += [at(*f["at"], z=-d), f"            Cone(0, {f['dia'] / 2:.4f}, {f['tip']:.4f}, {cut}        # the drill's point"]
            if f.get("cbore"):
                out += [at(*f["at"]), f"            Cylinder({f['cbore']['dia'] / 2:.4f}, {f['cbore']['depth']:.4f}, {cut}"]
            if f.get("csink"):
                r = f["csink"]["dia"] / 2
                tops = f.get("from_top") or [surface(feats, f, p, X, Y) for p in f["at"]]
                for s in dict.fromkeys(tops):
                    out += [at(*(p for p, q in zip(f["at"], tops) if q == s), z=-s), f"            Cone(0, {r:.4f}, {r / math.tan(math.radians(f['csink']['angle'] / 2)):.4f}, {cut}"]
        elif k == "pocket":
            turn = f", rotation={f['angle']:.4f}" if f.get("angle") else ""
            r, (w, h) = f.get("r") or 0.0, f["size"]
            shape = f"RectangleRounded({w:.4f}, {h:.4f}, {min(r, 0.4999 * min(w, h)):.4f}{turn})" if r > 0 else f"Rectangle({w:.4f}, {h:.4f}{turn})"
            sketch(here(f["center"]), "    " + shape)
        elif k == "slot":
            a, b = f["from"], f["to"]
            sketch(here(((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)), f"    SlotCenterToCenter({math.dist(a, b):.4f}, {f['width']:.4f}, rotation={math.degrees(math.atan2(b[1] - a[1], b[0] - a[0])):.4f})")
        elif k == "ring":
            sketch(here(f["center"]), f"    Circle({f['outer'] / 2:.4f})", f"    Circle({f['inner'] / 2:.4f}, mode=Mode.SUBTRACT)")
        elif k == "step":
            w = f["width"]
            for s in f["sides"]:
                p, box = {"left": ((w / 2, mid[1]), (w, Y)), "right": ((X - w / 2, mid[1]), (w, Y)), "front": ((mid[0], w / 2), (X, w)), "back": ((mid[0], Y - w / 2), (X, w))}[s]
                out += [at(p), f"            Box({box[0]:.4f}, {box[1]:.4f}, {deep}, {cut}        # {s}"]
        elif k == "outside":
            r = f.get("r") or 0.0
            inner = f"Circle({f['dia'] / 2:.4f}, mode=Mode.SUBTRACT)" if f.get("dia") else (f"RectangleRounded({f['size'][0]:.4f}, {f['size'][1]:.4f}, {min(r, 0.4999 * min(f['size'])):.4f}, mode=Mode.SUBTRACT)" if r > 0 else f"Rectangle({f['size'][0]:.4f}, {f['size'][1]:.4f}, mode=Mode.SUBTRACT)")
            sketch(here(mid), "    Rectangle(STOCK_X + 1, STOCK_Y + 1)", here(f["center"]), "    " + inner)
        elif k == "face":
            c = f.get("center", mid)
            out += [at(c), f"            Cylinder(radius={f['dia'] / 2:.4f}, height={deep}, {cut}"] if f.get("dia") else [at(mid), f"            Box(STOCK_X, STOCK_Y, {deep}, {cut}"]
    out += [
        "    return part.part", "", "",
        *_declared(feats, bx, by),
        "def main():",
        "    ap = argparse.ArgumentParser()", "    ap.add_argument('--export-dir', required=True)", "    ap.add_argument('--name', default='PART')", "    args = ap.parse_args()",
        "    out_dir = Path(args.export_dir)", "    out_dir.mkdir(parents=True, exist_ok=True)", "    solid = build_part()",
        "    step_p = out_dir / f'{args.name}.step'", "    stl_p = out_dir / f'{args.name}.stl'", "    export_step(solid, str(step_p))", "    export_stl(solid, str(stl_p))",
        "    bb = solid.bounding_box()", "    edges_out = []", "    for edge in solid.edges()[:600]:",
        "        pts = [edge.position_at(t / 12.0) for t in range(13)] if edge.geom_type != GeomType.LINE else [edge.position_at(0.0), edge.position_at(1.0)]",
        "        for p0, p1 in zip(pts, pts[1:]):",
        "            edges_out.append([round(v * TO_INCH, 4) for v in (p0.X, p0.Y, p0.Z, p1.X, p1.Y, p1.Z)])",
        "    print(json.dumps({'ok': True, 'step_path': str(step_p), 'stl_path': str(stl_p), 'bbox': {'x': [bb.min.X, bb.max.X], 'y': [bb.min.Y, bb.max.Y], 'z': [bb.min.Z, bb.max.Z]}, 'edges': edges_out}))",
        "", "", "if __name__ == '__main__':", "    main()", "",
    ]
    return "\n".join(out)


def _declared(feats: list[dict], bx: float, by: float) -> list[str]:
    """What the page's own Python (planner/python/mill.py) is told of the letters, which are not in the shape. Only there it is called."""
    out = [f"    engrave({f['text']!r}, at=({p[0] + bx:.4f}, {p[1] + by:.4f}), height={f['height']:.4f}, depth={f['depth']:.4f}, angle={f.get('angle') or 0:g}, align={f['align']!r}, z={0 - s:.4f})"
           for f in feats if f["type"] == "engrave" for p, s in zip(f["at"], f["down"])]
    return ["def engravings():", *out, "", ""] if out else []


def edges(norm: dict, feats: list[dict]) -> list[tuple[float, float, float, float, float, float]]:
    """Outlines of the block and of each feature at its top and bottom, in inches."""
    X, Y, Z = (float(norm["stock"][k]) for k in "xyz")
    bx, by = (-X / 2, -Y / 2) if norm["origin"] == "center" else (0.0, 0.0)
    s = 1 / 25.4 if norm["units"] == "mm" else 1.0
    out: list[tuple] = []

    def loop(pts: list[tuple[float, float]], z0: float, z1: float, posts: int = 4) -> None:
        q = [((x + bx) * s, (y + by) * s) for x, y in pts]
        for z in (z0, z1):
            out.extend((*a, -z * s, *b, -z * s) for a, b in zip(q, q[1:] + q[:1]))
        out.extend((*q[i * len(q) // posts], -z0 * s, *q[i * len(q) // posts], -z1 * s) for i in range(posts))

    def arc(cx: float, cy: float, r: float, a0: float = 0.0, a1: float = 360.0, m: int = 24) -> list[tuple[float, float]]:
        return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / m)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / m))) for i in range(m + (a1 - a0 < 360))]

    def rect(c: tuple, size: tuple, r: float = 0.0, angle: float = 0.0) -> list[tuple[float, float]]:
        u, v, r = size[0] / 2, size[1] / 2, min(r, min(size) / 2)
        pts = [p for (x, y, a) in ((u - r, -v + r, -90), (u - r, v - r, 0), (-u + r, v - r, 90), (-u + r, -v + r, 180)) for p in (arc(x, y, r, a, a + 90, 5) if r > 0 else [(x, y)])]
        ca, sa = math.cos(math.radians(angle)), math.sin(math.radians(angle))
        return [(c[0] + x * ca - y * sa, c[1] + x * sa + y * ca) for x, y in pts]

    loop([(0, 0), (X, 0), (X, Y), (0, Y)], 0, Z)
    for f in feats:
        k, d = f["type"], Z if f.get("depth") is None else f["depth"]
        if k == "engrave":
            for p, down in zip(f["at"], f["down"]):
                for q in (_font().outline(q, 30) for q in _strokes(f, p)):
                    out.extend(((a[0] + bx) * s, (a[1] + by) * s, -(down + d) * s, (b[0] + bx) * s, (b[1] + by) * s, -(down + d) * s) for a, b in zip(q, q[1:]))
        elif k == "hole":
            for x, y in f["at"]:
                loop(arc(x, y, f["dia"] / 2), 0, d)
                if f.get("cbore"):
                    loop(arc(x, y, f["cbore"]["dia"] / 2), 0, f["cbore"]["depth"])
        elif k in ("pocket", "outside") and f.get("size"):
            loop(rect(f["center"], f["size"], f.get("r") or 0.0, f.get("angle", 0.0)), 0, d)
        elif k == "outside":
            loop(arc(*f["center"], f["dia"] / 2), 0, d)
        elif k == "slot":
            (ax, ay), (ex, ey), r = f["from"], f["to"], f["width"] / 2
            a = math.degrees(math.atan2(ey - ay, ex - ax))
            loop(arc(ex, ey, r, a - 90, a + 90, 10) + arc(ax, ay, r, a + 90, a + 270, 10), 0, d)
        elif k == "ring":
            loop(arc(*f["center"], f["outer"] / 2), 0, d)
            loop(arc(*f["center"], f["inner"] / 2), 0, d)
        elif k == "step":
            for side in f["sides"]:
                w = f["width"]
                a, b = {"left": ((w, 0), (w, Y)), "right": ((X - w, 0), (X - w, Y)), "front": ((0, w), (X, w)), "back": ((0, Y - w), (X, Y - w))}[side]
                loop([a, b], 0, d, posts=2)
        elif k == "face":
            loop(arc(*f.get("center", (X / 2, Y / 2)), f["dia"] / 2) if f.get("dia") else [(0, 0), (X, 0), (X, Y), (0, Y)], d, d)
    return [tuple(round(v, 5) for v in e) for e in out]
