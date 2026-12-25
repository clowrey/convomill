#!/usr/bin/env python3
"""The parts of the examples, built beforehand, so that the public copy of the console shows them without starting its own Python first.

    ~/build123d-venv/bin/python online-copy/prebuilt.py OUT_DIR

OUT_DIR is what build.py made. Each program in it that has a part script is built with the same mill.py the page uses, and written to
prebuilt/KEY.json; prebuilt.json lists the keys. The key says all that a part depends on (page/part-engine/part_kept.js works out the same one), so a
script that somebody changes is built in the page as ever. What was built before is kept in ~/.cache/convomill-prebuilt.
"""
from __future__ import annotations

import json
import re
import shutil
import sys
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import folders  # noqa: E402

folders.import_all()

KEEP = Path.home() / ".cache" / "convomill-prebuilt"
M = 0xFFFFFFFF


def key_for(lists: list[bytes]) -> str:
    """keyFor() of page/part-engine/part_kept.js"""
    a, b, c, d, n = 0xDEADBEEF, 0x41C6CE57, 0x9E3779B9, 0x85EBCA6B, 0
    for body in lists:
        for v in body:
            a, b, c, d = (a ^ v) * 2654435761 & M, (b ^ v) * 1597334677 & M, (c ^ v) * 3266489909 & M, (d ^ v) * 668265263 & M
            a ^= b >> 13
            c ^= d >> 11
        n += len(body)
        a, b, c, d = (a ^ 0x100) * 2654435761 & M, (b ^ n) * 1597334677 & M, (c ^ 0x101) * 3266489909 & M, (d ^ n) * 668265263 & M

    def mix(x: int) -> int:
        x = (x ^ (x >> 16)) * 2246822507 & M
        x = (x ^ (x >> 13)) * 3266489909 & M
        return x ^ (x >> 16)
    return "".join(f"{mix(x):08x}" for x in (a ^ d, b ^ c, c ^ a, d ^ b))[:26]


def _read_script(text: str) -> tuple[str, str] | None:
    """readScript() of part_kept.js: (without comments and empty lines, that again without what its texts say), or None: not read for certain"""
    if re.search(r"[\r\f\v\0]", text):
        return None
    bare: list[str] = []
    code: list[str] = []
    i = 0
    while i < len(text):
        c = text[i]
        if c == "\\":
            return None
        if c == "#":
            i = (text.find("\n", i) + 1 or len(text) + 1) - 1
            continue
        if c == "\n":
            while bare and bare[-1] in " \t":
                bare.pop()
                code.pop()
            if bare and bare[-1] != "\n":
                bare.append("\n")
                code.append("\n")
            i += 1
            continue
        if c not in "\"'":
            bare.append(c)
            code.append(c)
            i += 1
            continue
        k = i
        while k > 0 and re.match(r"[A-Za-z0-9_\x80-\U0010ffff]", text[k - 1]):
            k -= 1
        formula, q = bool(re.search("[ft]", text[k:i], re.I)), c * 3 if text.startswith(c * 3, i) else c
        bare.append(q)
        code.append(q)
        i += len(q)
        deep, ended = 0, False
        while i < len(text):
            c = text[i]
            if not deep and text.startswith(q, i):
                bare.append(q)
                code.append(q)
                i += len(q)
                ended = True
                break
            if deep:
                if c in "#\\\n":
                    return None
                if c in "\"'":
                    end = text.find(c, i + 1)
                    if end < 0 or re.search(r"['\"\\\n{}#]", text[i + 1:end]):
                        return None
                    bare.append(text[i:end + 1])
                    code.append(c + c)
                    i = end + 1
                    continue
                deep += (c == "{") - (c == "}")
                bare.append(c)
                code.append(c)
                i += 1
                continue
            if c == "\n" and len(q) == 1:
                return None
            if c == "\\":
                if formula:
                    return None
                bare.append(text[i:i + 2])
                i += 2
                continue
            if formula and c == "{":
                if text[i + 1:i + 2] == "{":
                    bare.append("{{")
                    i += 2
                    continue
                deep = 1
                code.append(c)
            if c == "\n":
                code.append(c)
            bare.append(c)
            i += 1
        if not ended:
            return None
    b, c = "".join(bare).rstrip(" \t\n"), "".join(code).rstrip(" \t\n")
    return b and b + "\n", c and c + "\n"


_ODD = re.compile(r"\b(?:setup|vise|clamp|exec|eval|compile|globals|locals|vars|dir|setattr|delattr|getattr|open|input|breakpoint|help)\b|\b_\w+__\b|__\w", re.A)
_KNOWN = {"build123d", "mill", "math", "itertools", "functools", "numpy"}
_FACES = ("+X", "-X", "+Y", "-Y", "+Z", "-Z")
_NUMBER = r"-?(?:\d+(?:\.\d*)?|\.\d+)"
_VALUE = rf"""\"[ -!#-\[\]-~]*\"|'[ -&(-\[\]-~]*'|{_NUMBER}|\((?: ?{_NUMBER} ?,){{2}} ?{_NUMBER} ?\)|True|False|None"""
_CALL = re.compile(rf"(setup|vise|clamp)\(((?:(?:\w+ ?= ?)?(?:{_VALUE})(?:, ?(?=[^ )])|(?=\))))*)\)", re.A)
_ONE = re.compile(rf"(?:(\w+) ?= ?)?({_VALUE})(?:, ?|$)", re.A)
_TAKES = {"setup": ("name", "face", "origin"), "vise": ("jaws", "grip", "opening"), "clamp": ("at", "size", "moved")}


def _plain(code: str) -> bool:
    if _ODD.search(code):
        return False
    for line in code.split("\n"):
        if re.search(r"\b(?:import|mill)\b", line, re.A):
            m = re.fullmatch(r"(?:from (\w+) import (\*|\w+(?: as \w+)?(?:, \w+(?: as \w+)?)*)|import (\w+)(?: as \w+)?)", line.strip(), re.A)
            if not m or (m[1] or m[3]) not in _KNOWN or (m[1] == "mill" and m[2] != "*") or m[3] == "mill":
                return False
    return True


def _value(t: str):
    if t[0] in "\"'":
        return t[1:-1]
    if t[0] == "(":
        return [float(v) for v in t[1:-1].split(",")]
    return {"True": True, "False": False, "None": None}[t] if t in ("True", "False", "None") else float(t)


def end_of(script: str) -> dict | None:
    """endOf() of part_kept.js: {"text": what the shape depends on, "setups", "holding"}, or None: all of the script counts"""
    q = _read_script(script)
    if q is None:
        return None
    lines, codes = (x.split("\n")[:-1] for x in q)
    if len(lines) != len(codes):
        return None
    n, said = len(lines), []
    while n and (m := _CALL.fullmatch(lines[n - 1])):
        said.insert(0, m)
        n -= 1
    if not _plain("\n".join(codes[:n])):
        return None
    setups, holding = [], []

    def three(v) -> bool:
        return isinstance(v, list)

    def num(v) -> bool:
        return isinstance(v, float)
    for m in said:
        what, takes, o, at = m[1], _TAKES[m[1]], {}, 0
        for one in _ONE.finditer(m[2]):
            key = one[1] or (takes[at] if 0 <= at < len(takes) else "")
            at = -1 if one[1] else at + 1
            if key not in takes or key in o:
                return None
            o[key] = _value(one[2])
        if what == "setup":
            name, face, origin = o.get("name", "top"), o.get("face", "+Z"), o.get("origin", "model")
            if not isinstance(name, str) or not isinstance(face, str):
                return None
            face = face.upper()
            face = "+" + face if len(face) == 1 else face
            if isinstance(origin, str):
                origin = origin.lower().replace("centre", "center")
                if origin not in ("model", "corner", "center"):
                    return None
            elif not three(origin):
                return None
            if face not in _FACES or any(s["name"] == name for s in setups):
                return None
            setups.append({"name": name, "face": face, "origin": origin})
            continue
        setup = setups[-1]["name"] if setups else "top"
        if what == "vise":
            jaws, grip, opening = o.get("jaws", "Y"), o.get("grip", 0.25), o.get("opening")
            if jaws not in ("x", "y", "X", "Y") or not num(grip) or grip <= 0 or not (opening is None or (num(opening) and opening > 0)):
                return None
            holding.append({"kind": "vise", "jaws": jaws.upper(), "grip": grip, "opening": opening, "setup": setup})
        else:
            place, size, moved = o.get("at"), o.get("size", [1.0, 1.0, 0.5]), o.get("moved", False)
            if not three(place) or not three(size) or min(size) <= 0 or not isinstance(moved, bool):
                return None
            holding.append({"kind": "clamp", "at": place, "size": size, **({"moved": True} if moved else {}), "setup": setup})
    setups = setups or [{"name": "top", "face": "+Z", "origin": "model"}]
    return {"text": "".join(f"{x}\n" for x in lines[:n]) + f"# up: {' '.join(s['face'] for s in setups)}\n", "setups": setups, "holding": holding}


def own_of(folder: Path) -> list[bytes]:
    """the page's own files that a part depends on"""
    return [(folder / folders.address_of(n)).read_bytes() for n in ("mill.py", "stick_font.py", "sign_text.py", "sign_fonts.js", "gear_teeth.py", "machine_parts.py")]


def built(folder: Path, scripts: dict[str, tuple[str, str]]) -> int:
    """Builds what is not in KEEP yet: {key: (name, the part's Python)}, with the mill.py and part_worker.js of this folder. How many that were."""
    KEEP.mkdir(parents=True, exist_ok=True)
    todo = [k for k in scripts if not (KEEP / f"{k}.json").is_file()]
    if todo:
        sys.path.insert(0, str((folder / folders.address_of("mill.py")).parent))
        run = re.search(r"const RUN = `(.*?)`;", (folder / folders.address_of("part_worker.js")).read_text(encoding="utf-8"), re.S)[1]        # the page's own way to build one
        ns: dict = {}
        exec(run, ns)  # noqa: S102
        sheet = (folder / folders.address_of("sheet_metal.py")).read_text(encoding="utf-8")
        for k in todo:
            head, *big = ns["_run"](scripts[k][1])
            res = json.loads(head)
            if res.get("error"):
                raise SystemExit(f"{scripts[k][0]}: {res['error']}")
            for name, a in zip(("verts", "tris", "edges"), big):
                # (to a millionth of a thousandth: points that are the same stay the same)
                res[name] = a.tolist() if name == "tris" else [round(v, 9) + 0.0 for v in a.tolist()]
            end = end_of(scripts[k][1])
            if end and (res.get("nest") or [res["setups"], res["holding"]] != [end["setups"], end["holding"]]):
                raise SystemExit(f"{scripts[k][0]}: its setup(), vise() and clamp() lines were not read right")
            # (what the page would ask about it next: is it sheet metal? sheetOf() of part_engine.js)
            if not res.get("nest"):
                res["sheet"] = {"v": key_for([sheet.encode("utf-8")]), "look": json.loads(ns["_sheet_of"](sheet))}
            (KEEP / f"{k}.json").write_text(json.dumps(res, separators=(",", ":")), encoding="utf-8")
    return len(todo)


def main(out: Path) -> dict:
    own = own_of(out)
    files = json.loads((out / "bundle.json").read_text(encoding="utf-8"))["files"]
    scripts = {}
    for name, text in files.items():
        if name.endswith(".cad.json"):
            side = json.loads(text)
            # (a STEP file does not come with the page)
            if str(side.get("part_script") or "").strip() and not side.get("part_step"):
                text = side["part_script"]
                end = end_of(text)          # (how it is held makes no other shape)
                scripts[key_for([*own, (end["text"] if end else text).encode("utf-8"), b""])] = (Path(name).name[:-len(".cad.json")], text)
    todo = built(out, scripts)
    into = (out / folders.address_of("prebuilt.json")).with_name("prebuilt")
    shutil.rmtree(into, ignore_errors=True)
    into.mkdir()
    for k in scripts:
        shutil.copyfile(KEEP / f"{k}.json", into / f"{k}.json")
    (out / folders.address_of("prebuilt.json")).write_text(json.dumps({"parts": sorted(scripts)}), encoding="utf-8")
    return {"parts": len(scripts), "built": todo, "bytes": sum(p.stat().st_size for p in into.iterdir())}


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    print(json.dumps(main(Path(sys.argv[1]))))
