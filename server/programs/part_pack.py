"""A program with all that belongs to it as one file, to open on another computer or on the one at the mill: NAME.millpart.

It is JSON: {"millpart": 1, "first": "PART.dp", "files": [{"name": "PART.dp", "text": ...}, {"name": "PART.cad.json", "text": ...},
{"name": "PART.cad.step", "data": base64}, ...]}, the programs of the part's other sides included. Nothing in it is run here: a part's
Python only ever runs in the page's own sandbox.
"""
from __future__ import annotations

import base64
import json
import re
from pathlib import Path

PROGRAMS = (".dp", ".ngc", ".nc", ".tap")
BESIDE = (".args", ".cad.json", ".cad.step", ".cad.dxf", ".cad.svg")
MOST = 60_000_000
_NAME = re.compile(r"^([^/\\\0]{1,120}?)(\.dp|\.ngc|\.nc|\.tap|\.args|\.cad\.json|\.cad\.step|\.cad\.dxf|\.cad\.svg)$", re.I)
_ARGS = re.compile(r"^\s*(?:--units (?:mm|inch)|--offset E\d{1,2}=[-\d.,]+)(?:\s+(?:--units (?:mm|inch)|--offset E\d{1,2}=[-\d.,]+))*\s*$")


def pack(programs: list[Path]) -> dict:
    """programs: the one it is about first."""
    files = []
    for p in programs:
        for ext in (p.suffix, *BESIDE):
            f = p.with_name(p.stem + ext)
            if f.is_file():
                body = f.read_bytes()
                files.append({"name": f.name, "data": base64.b64encode(body).decode("ascii")} if ext in (".cad.step", ".cad.dxf", ".cad.svg") else {"name": f.name, "text": body.decode("utf-8", "replace")})
    return {"millpart": 1, "first": programs[0].name, "files": files}


def _renamed(raw: dict, names: dict[str, str]) -> dict:
    """a sidecar in which the programs have other names; names: lower case -> new"""
    new = lambda v: names.get(str(v).lower(), v)  # noqa: E731
    made, cam = raw.get("made_from"), raw.get("part_cam")
    if isinstance(made, dict) and made.get("kind") in ("side", "sizes", "jaws"):
        raw["made_from"] = {**made, "text": new(made.get("text")), **({"after": {new(q): mark for q, mark in made["after"].items()}} if isinstance(made.get("after"), dict) else {})}
    if isinstance(cam, dict) and cam.get("name"):
        raw["part_cam"] = {**cam, "name": new(cam["name"])}
    if raw.get("name"):
        raw["name"] = new(raw["name"])
    return raw


def _without_ids(body: bytes) -> bytes:
    """a sidecar without the tools that were named for the job by their id in a library (tool_levels.py): L7 is another tool in another shop"""
    raw = json.loads(body)
    cam = raw.get("part_cam")
    job = cam.get("job") if isinstance(cam, dict) else None
    first = job.get("first") if isinstance(job, dict) else None
    if not isinstance(first, list) or not any(isinstance(t, str) for t in first):
        return body
    some = [t for t in first if not isinstance(t, str)]
    return json.dumps({**raw, "part_cam": {**{k: v for k, v in cam.items() if k != "job"}, **({"job": {**job, "first": some}} if some else {})}}, indent=1).encode("utf-8")


def unpack(text, there, free) -> tuple[dict[str, bytes], str, str]:
    """({file name: its bytes}, the program to open, "") of such a file, or ({}, "", what is wrong with it).
    there(stem): what is in the list under that name, {ending: bytes}, or None; free(stem): a name that is not taken yet."""
    wrong = lambda why: ({}, "", why)  # noqa: E731
    try:
        got = json.loads(text)
        files = got["files"]
        assert got["millpart"] == 1 and isinstance(files, list) and 0 < len(files) <= 200
    except (KeyError, TypeError, ValueError, AssertionError):
        return wrong("This is no part file, or one of a newer version")
    sets: dict[str, dict[str, bytes]] = {}
    room = 0
    for f in files:
        m = _NAME.match(str(f.get("name") or "")) if isinstance(f, dict) else None
        if not m:
            return wrong("There is a file in it that does not belong there")
        ext = m[2].lower()
        try:
            body = f["text"].encode("utf-8") if isinstance(f.get("text"), str) else base64.b64decode(str(f["data"]), validate=True)
        except (KeyError, ValueError):
            return wrong(f"{m[0]} did not arrive whole")
        room += len(body)
        if room > MOST:
            return wrong("It is too big")
        if ext == ".args" and not _ARGS.match(body.decode("utf-8", "replace")):
            return wrong(f"{m[0]} can't be read")
        if ext == ".cad.json":
            try:
                assert isinstance(json.loads(body), dict)
            except (ValueError, AssertionError):
                return wrong(f"{m[0]} can't be read")
        if ext in PROGRAMS and (not body.strip() or b"\0" in body):
            return wrong(f"{m[0]} is empty, or no text")
        sets.setdefault(m[1], {})[ext] = body
    if any(sum(e in PROGRAMS for e in s) != 1 for s in sets.values()):
        return wrong("There is a part without its program in it")
    # what is there already just as it comes stays; else none that is there is written over
    if len({stem.lower() for stem in sets}) < len(sets):
        return wrong("Two programs in it have the same name")
    names, same = {}, set()
    for stem, s in sets.items():
        own = there(stem)
        if own != s and ".cad.json" in s:
            s[".cad.json"] = _without_ids(s[".cad.json"])
        if own == s:
            names[stem.lower()] = stem
            same.add(stem)
        else:
            names[stem.lower()] = free(stem)
    if same and len(same) < len(sets) and any(names[q.lower()] != q for q in sets if q not in same):
        names, same = {stem.lower(): free(stem) for stem in sets}, set()          # one of them is another one now: they stay together
    out: dict[str, bytes] = {}
    for stem, s in sets.items():
        if stem in same:
            continue
        for ext, body in s.items():
            if ext == ".cad.json" and any(k != v.lower() for k, v in names.items()):
                body = json.dumps(_renamed(json.loads(body), names), indent=1).encode("utf-8")
            out[names[stem.lower()] + ext] = body
    m = _NAME.match(str(got.get("first") or ""))
    stem = m[1] if m and m[1] in sets else next(iter(sets))
    return out, names[stem.lower()] + next(e for e in sets[stem] if e in PROGRAMS), ""
