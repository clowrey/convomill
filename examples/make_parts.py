#!/usr/bin/env python3
"""The example parts of the program list: every parts/NAME.py is built with build123d, its program made by the page's own
planner, and both are written to examples/programs/NAME.dp (or .ngc) and NAME.cad.json, as the page would keep them.

    bash linuxcnc/get-linuxcnc/lcnc-env.sh python3 examples/make_parts.py [NAME ...]

    AS_PLANNED=FOLDER ... make_parts.py [NAME ...]     only for tests/linuxcnc/through_check.py: into FOLDER, each feed where it was planned to begin (planner/speeds-and-feeds/slow_in_time.js)

Then examples/example_pictures.py draws their small pictures for the program list.

A part begins with a line that says what it is and one for its block and material:
    # block: SIDE TOP UNDER MATERIAL     what the block has more than the part, on each side, on top and underneath
    # sides                              (if it is to be cut from all the sides it needs: one program, with a stop at each turn)
    # gcode                              (its program as G-code, NAME.ngc, which clears faster; else as conversational events)
    # gentle: 2500 rpm, 0.25 mill, 0.5 spot, 0.201 drill       (for a mill that nobody knows: light cuts, no faster than this, and with these tools only)
    # title: ...                         (what it is, where the first line has to stay another one: a part put together with Build)
Sizes that the page offers to change are named numbers, one a line, each with a comment (page/part/part_sizes.js)."""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
REPO = folders.REPO
from console_core import program_mark, validate_dp_program  # noqa: E402
from test_make_examples import NODE, SIM_TOOLS, build_python, clean_env  # noqa: E402

BUILD = """
import json, sys
sys.path.insert(0, sys.argv[1])
import mill
out = {}
for name, script in json.load(sys.stdin).items():
    mill.reset()
    ns = {"__name__": "part"}
    exec(script, ns)
    out[name] = {**mill.collect(ns), "edges": []}
json.dump(out, sys.stdout)
"""


GENTLE = 0.6         # "Light or worn: it cuts gently", as the page has it under This shop


def gentle_of(script: str) -> dict:
    """what its line "# gentle: 2500 rpm, 0.25 mill" means for the planner (cleanCam() in planner/part_program.js, which keeps it with the program); {}: it has none"""
    m = re.search(r"^# gentle: (\d+) rpm, (.*)$", script, re.M)
    k = 25.4 if re.search(r"^units\([\"']mm[\"']\)", script, re.M) else 1
    return {"gentle": {"force": GENTLE, "rpm": int(m[1]), "tools": [[round(float(d) / k, 5), use] for d, use in re.findall(r"([\d.]+) (\w+)", m[2])]}, "fast": False} if m else {}


def in_a_line(says: str, wide: int = 60) -> str:
    """what a part is, in one text of the control: whole words, and none of the signs it can't have"""
    text = re.sub(r"[^A-Z0-9 .,/-]", " ", says.upper().replace(":", ",")).strip()
    if len(text) > wide:
        text = text[:wide + 1].rsplit(" ", 1)[0]
        text = re.sub(r"(?: (?:A|AN|AND|THE|OF|TO|IN|FOR|WITH|ITS))+$", "", text)
    return re.sub(r" +", " ", text).rstrip(" ,")


def main(names: list[str]) -> int:
    files = [p for p in sorted((folders.REPO / "examples/parts").glob("*.py")) if not names or p.stem in names]
    scripts = {p.stem: p.read_text(encoding="utf-8") for p in files}
    r = subprocess.run([build_python() or "python3", "-B", "-c", BUILD, str(folders.REPO / "planner/python")], input=json.dumps(scripts), env=clean_env(), capture_output=True, text=True, check=False)
    if r.returncode:
        print(r.stderr[-1500:])
        return 1
    built = json.loads(r.stdout)
    tools = [{"tool": int(m[1]), "diameter": float(m[2]), "comment": m[3]} for m in re.finditer(r"^T(\d+) .*?D([\d.]+).*?;(.*)$", SIM_TOOLS.read_text(encoding="utf-8"), re.M)]
    jobs, blocks, gentle = [], {}, {}
    kinds = {name: "ngc" if re.search(r"^# gcode$", s, re.M) else "dp" for name, s in scripts.items()}
    for name, part in built.items():
        side, top, under, material = re.search(r"^# block: (\S+) (\S+) (\S+) (\w+)$", scripts[name], re.M).groups()
        lo, hi = part["bounds"]["min"], part["bounds"]["max"]
        size, setup = [b - a for a, b in zip(lo, hi)], part["setups"][0]
        zero = [size[0] / 2, size[1] / 2] if setup["origin"] == "center" else [0, 0]
        box = {"min": [-zero[0] - float(side), -zero[1] - float(side), -size[2] - float(under)], "max": [size[0] - zero[0] + float(side), size[1] - zero[1] + float(side), float(top)]}
        blocks[name] = (box, material)
        k = 1 / 25.4 if part["units"] == "mm" else 1
        gentle[name] = gentle_of(scripts[name])
        jobs.append({"part": part, "options": {"tools": tools, "material": material, "maxRpm": 3750, "spindle": {"hp": 5, "full": 3750, "low": 420}, "machine": {"rapid": 60, "accel": 10, "change": 2}, "out": kinds[name], "name": name, "block": {q: [v * k for v in box[q]] for q in box}, **gentle[name], **({"asPlanned": True} if os.environ.get("AS_PLANNED") else {})}, "whole": bool(re.search(r"^# sides$", scripts[name], re.M))})
    plan = lambda some: json.loads(subprocess.run([NODE, str(folders.REPO / "for-developers/make_program.mjs")], input=json.dumps(some), capture_output=True, text=True, check=True).stdout)          # noqa: E731
    made = plan(jobs)
    # (what one side leaves the next ones may get, as the page has it: whether anything is missing is known at the end, and looked at below)
    again = [i for i, (j, m) in enumerate(zip(jobs, made)) if j["whole"] and not m["ok"]]
    if again:
        for i, m in zip(again, plan([{**jobs[i], "options": {**jobs[i]["options"], "partial": True}} for i in again])):
            made[i] = m
    bad = 0
    folder = Path(os.environ.get("AS_PLANNED") or folders.PROGRAMS)
    known = {t["tool"]: t for t in tools}
    for (name, p), m in zip(built.items(), made):
        # (one for all sides: it has to be all of the part)
        left = [m["check"]["words"]] if m["ok"] and m.get("kept") and not m["check"]["done"] else []
        if not m["ok"] or left:
            bad += 1
            print(f"{name}: NOT MADE: {'; '.join(m['errors'] + left)[:400]}")
            continue
        box, material = blocks[name]
        k, kind = 25.4 if p["units"] == "mm" else 1, kinds[name]
        if m.get("kept"):           # (it may begin with another side than the part's own first one: its block is as that holding has it)
            box = {q: [v * k for v in m["block"][q]] for q in ("min", "max")}
        title = re.search(r"^# title: (.*)$", scripts[name], re.M)
        says = (title[1] if title else scripts[name].splitlines()[0].lstrip("# ")).rstrip(".")
        script = re.sub(r"^# (?:block: .*|sides|gcode|gentle: .*|title: .*)\n", "", scripts[name], flags=re.M)
        text = m["program"].replace("MADE FROM THE PART", in_a_line(says), 1)
        errors = [] if kind == "ngc" else validate_dp_program(text, units=p["units"], name=f"{name}.dp").errors          # (test_examples.py runs them all)
        if errors:
            bad += 1
            print(f"{name}: {errors[:2]}")
            continue
        stock = {a: [round(box["min"][i], 4), round(box["max"][i], 4)] for i, a in enumerate("xyz")}
        raw = {"schema_version": 1, "name": name, "units": p["units"], "origin": p["setups"][0]["origin"], "stock_bbox": stock, "stock": {a: round(b - c, 4) for a, (c, b) in stock.items()},
               "part_script": script, "part_setup": p["setups"][0]["name"] if m.get("kept") else m["setup"], "part_cam": {"out": kind, "material": material, "maxRpm": 3750, "spot": True, "coolant": True, "tabs": True, "name": name, "over": {}, **gentle[name]},
               "part_cuts": {**m["list"], **({"whole": m["kept"]} if m.get("kept") else {})},
               "made_with": {str(t): [round(known[t]["diameter"], 5), known[t]["comment"][:80]] for t in m["tools"]}, "made_text": program_mark(text, kind == "dp"), "title": says, "example": True}
        (folder / f"{name}.{kind}").write_text(text, encoding="utf-8")
        (folder / f"{name}.{'dp' if kind == 'ngc' else 'ngc'}").unlink(missing_ok=True)
        (folder / f"{name}.cad.json").write_text(json.dumps(raw, indent=1), encoding="utf-8")
        args = folder / f"{name}.args"
        if p["units"] == "mm" and kind == "dp":
            args.write_text("--units mm\n", encoding="utf-8")
        else:
            args.unlink(missing_ok=True)
        print(f"{name}: {len(m['cuts'])} cuts, T{', T'.join(map(str, m['tools']))}{'; ' + '; '.join(m['warnings'])[:200] if m['warnings'] else ''}")
    return 1 if bad else 0

if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
